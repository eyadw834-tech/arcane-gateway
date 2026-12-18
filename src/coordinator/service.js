import { AppError, ERRORS } from '../shared/errors.js';
import { maskNumber, normalizeNumber } from '../shared/util/phone.js';
import { newTicket } from '../shared/util/ticket.js';

/**
 * كل منطق التوزيع: مين ياخد الرقم الجديد، وإزاي نوصل لحالة جلسة معينة.
 * السايت والبوت الاتنين بيكلموا الكلاس ده، فمفيش منطق مكرر.
 */
export class PairingService {
  constructor({ registry, config, logger, management }) {
    this.registry = registry;
    this.config = config;
    this.logger = logger;
    this.management = management;
  }

  async _call(worker, path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
    let res;
    try {
      res = await fetch(worker.url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.workerSecret}`
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err) {
      this.logger?.warn({ worker: worker.id, path, err: err.message }, 'worker unreachable');
      throw ERRORS.workerDown();
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.code === 'full') throw ERRORS.full();
      if (data.code === 'not_found') throw ERRORS.notFound();
      if (data.code === 'invalid_number') throw ERRORS.invalidNumber();
      if (data.code === 'already_connected') throw ERRORS.alreadyConnected();
      if (data.code === 'unauthorized') {
        throw new AppError('worker_auth', 502, 'توكن الووركر غلط — اتأكد إن WORKER_SECRET واحد في كل مكان');
      }
      throw new AppError(data.code || 'worker_error', 502, data.message || 'السيرفر رفض الطلب');
    }
    return data;
  }

  _decorate(snapshot, worker, fallbackTicket) {
    return {
      ticket: snapshot.ticket || fallbackTicket,
      number: snapshot.number,
      status: snapshot.status,
      code: snapshot.code ?? null,
      codeExpiresAt: snapshot.codeExpiresAt ?? null,
      connectedAt: snapshot.connectedAt ?? null,
      createdAt: snapshot.createdAt ?? null,
      worker: { id: worker.id, label: worker.label }
    };
  }

  async pair(rawNumber, meta = {}) {
    const number = normalizeNumber(rawNumber);
    if (!number) throw ERRORS.invalidNumber();

    const existing = this.registry.sessionByNumber(number);
    if (existing) {
      const snapshot = await this._call(existing.worker, `/worker/sessions/${number}`).catch(() => null);
      if (snapshot) {
        this.registry.recordTicket(snapshot.ticket, existing.worker.id, number);
        return { ...this._decorate(snapshot, existing.worker), reused: true };
      }
    }

    let worker = this.registry.pickWorker();
    if (!worker) {
      if (this.registry.workerCount() === 0) throw ERRORS.noWorkers();
      const gotCapacity = await this.registry.waitForCapacity(this.config.queueTimeoutMs);
      if (!gotCapacity) throw ERRORS.full();
      worker = this.registry.pickWorker();
      if (!worker) throw ERRORS.full();
    }

    const ticket = newTicket();
    const snapshot = await this._call(worker, '/worker/sessions', {
      method: 'POST',
      body: { number, ticket, chatId: meta.chatId, surface: meta.surface }
    });
    this.registry.recordTicket(ticket, worker.id, number);
    // سر إدارة الجلسة: بيتولد هنا، بيترجع مرة واحدة، ومخزن كـ hash بس
    const credentials = this.management ? await this.management.issue({ workerId: worker.id, number }) : null;
    this.logger?.info({ worker: worker.id, surface: meta.surface || 'web' }, 'pairing routed to worker');
    return { ...this._decorate(snapshot, worker, ticket), reused: false, credentials };
  }

  async status(ticket) {
    const entry = this.registry.ticketEntry(ticket);
    if (!entry) throw ERRORS.notFound();
    const worker = this.registry.getWorker(entry.workerId);

    if (!worker || worker.status === 'down') {
      const cached = worker?.sessions.get(entry.number);
      return {
        ticket: String(ticket),
        number: maskNumber(entry.number),
        status: cached?.status || 'worker_down',
        code: null,
        codeExpiresAt: null,
        connectedAt: cached?.connectedAt || null,
        workerDown: true,
        worker: { id: entry.workerId, label: worker?.label || entry.workerId }
      };
    }

    const snapshot = await this._call(worker, `/worker/sessions/${entry.number}`).catch(() => null);
    if (!snapshot) {
      return {
        ticket: String(ticket),
        number: maskNumber(entry.number),
        status: 'worker_down',
        code: null,
        codeExpiresAt: null,
        connectedAt: null,
        workerDown: true,
        worker: { id: worker.id, label: worker.label }
      };
    }
    return this._decorate(snapshot, worker, String(ticket));
  }

  async refresh(ticket) {
    const entry = this.registry.ticketEntry(ticket);
    if (!entry) throw ERRORS.notFound();
    const worker = this.registry.getWorker(entry.workerId);
    if (!worker || worker.status === 'down') throw ERRORS.workerDown();
    const snapshot = await this._call(worker, `/worker/sessions/${entry.number}/refresh-code`, { method: 'POST' });
    return this._decorate(snapshot, worker, String(ticket));
  }

  async disconnect(ticket) {
    const entry = this.registry.ticketEntry(ticket);
    if (!entry) throw ERRORS.notFound();
    const worker = this.registry.getWorker(entry.workerId);
    this.registry.dropTicket(ticket);
    if (!worker || worker.status === 'down') return { ok: true, workerDown: true };
    await this._call(worker, `/worker/sessions/${entry.number}/disconnect`, { method: 'POST' }).catch(() => null);
    return { ok: true };
  }

  async kill(number) {
    const found = this.registry.sessionByNumber(number);
    if (!found) throw ERRORS.notFound();
    await this._call(found.worker, `/worker/sessions/${number}/disconnect`, { method: 'POST' });
    for (const [ticket, entry] of [...this.registry.tickets]) {
      if (entry.number === String(number)) this.registry.dropTicket(ticket);
    }
    await this.management?.dropByNumber(number);
    return { ok: true, worker: found.worker.id };
  }

  // ------------------------------------------------- إدارة الجلسة (session secret)

  async _requireManage(sessionId, secret) {
    if (!this.management) throw ERRORS.unauthorized();
    const record = await this.management.verify(sessionId, secret);
    if (!record) throw ERRORS.unauthorized();
    return record;
  }

  async _manageSnapshot(record) {
    const worker = this.registry.getWorker(record.workerId);
    const base = {
      sessionId: record.sessionId,
      number: maskNumber(record.number),
      worker: { id: record.workerId, label: worker?.label || record.workerId },
      workerDown: !worker || worker.status === 'down'
    };
    if (!worker || worker.status === 'down') {
      return { ...base, status: 'worker_down', stats: null, settings: null };
    }
    const snapshot = await this._call(worker, `/worker/sessions/${record.number}`).catch(() => null);
    if (!snapshot) return { ...base, status: 'worker_down', stats: null, settings: null, workerDown: true };
    return {
      ...base,
      status: snapshot.status,
      connectedAt: snapshot.connectedAt || null,
      stats: snapshot.stats || null,
      settings: snapshot.settings || null
    };
  }

  async manageStatus({ sessionId, secret }) {
    const record = await this._requireManage(sessionId, secret);
    return this._manageSnapshot(record);
  }

  async manageSettings({ sessionId, secret, settings }) {
    const record = await this._requireManage(sessionId, secret);
    const worker = this.registry.getWorker(record.workerId);
    if (!worker || worker.status === 'down') throw ERRORS.workerDown();
    await this._call(worker, `/worker/sessions/${record.number}/settings`, {
      method: 'POST',
      body: { settings: settings || {} }
    });
    return this._manageSnapshot(record);
  }

  async manageDisconnect({ sessionId, secret }) {
    const record = await this._requireManage(sessionId, secret);
    const worker = this.registry.getWorker(record.workerId);
    if (worker && worker.status === 'up') {
      await this._call(worker, `/worker/sessions/${record.number}/disconnect`, { method: 'POST' }).catch(() => null);
    }
    for (const [ticket, entry] of [...this.registry.tickets]) {
      if (entry.number === record.number) this.registry.dropTicket(ticket);
    }
    await this.management.drop(record.sessionId);
    return { ok: true };
  }

  async manageReset({ sessionId, secret }) {
    await this._requireManage(sessionId, secret);
    const rotated = await this.management.rotate(sessionId, secret);
    if (!rotated) throw ERRORS.unauthorized();
    return rotated;
  }

  /** للأدمن: بيقرا لايف من كل ووركر، ولو مش متاح بيرجع للكاش. */
  async overview() {
    const workers = this.registry.workerList();
    const sessions = [];
    await Promise.all(
      workers.map(async (worker) => {
        const live = this.registry.getWorker(worker.id);
        if (!live || live.status !== 'up') {
          for (const session of live?.sessions.values() || []) {
            sessions.push({ workerId: worker.id, workerLabel: worker.label, workerStatus: 'down', ...session });
          }
          return;
        }
        try {
          const data = await this._call(live, '/worker/sessions', { timeoutMs: 6000 });
          for (const session of data.sessions || []) {
            sessions.push({ workerId: worker.id, workerLabel: worker.label, workerStatus: 'up', ...session });
          }
        } catch {
          for (const session of live.sessions.values()) {
            sessions.push({ workerId: worker.id, workerLabel: worker.label, workerStatus: 'stale', ...session });
          }
        }
      })
    );
    return {
      ...this.registry.stats(),
      workers,
      sessions: sessions.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    };
  }
}
