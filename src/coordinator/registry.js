import { EventEmitter } from 'node:events';

/**
 * سجل الووركرز: مين شغال، كام جلسة، وآخر نبضة.
 * هو المصدر الوحيد للحقيقة في الكوردينيتور.
 */
export class Registry extends EventEmitter {
  constructor({ maxTotalSessions = 0, workerStaleMs = 45000, logger } = {}) {
    super();
    this.maxTotalSessions = maxTotalSessions;
    this.workerStaleMs = workerStaleMs;
    this.logger = logger;
    this.workers = new Map();
    this.tickets = new Map();
    this.waiters = new Set();
    this.sweeper = setInterval(() => this.checkStale(), Math.max(2000, Math.floor(workerStaleMs / 3)));
    this.sweeper.unref?.();
  }

  upsert({ id, url, label, cap }) {
    if (!id) return null;
    let worker = this.workers.get(id);
    if (!worker) {
      worker = {
        id,
        url,
        label: label || id,
        cap: Math.max(1, Number(cap) || 1),
        live: 0,
        connected: 0,
        waiting: 0,
        sessions: new Map(),
        lastSeen: Date.now(),
        status: 'up'
      };
      this.workers.set(id, worker);
      this.logger?.info({ id, cap: worker.cap }, 'worker joined');
    } else {
      if (url) worker.url = url;
      if (label) worker.label = label;
      if (cap) worker.cap = Math.max(1, Number(cap));
      if (worker.status === 'down') {
        worker.status = 'up';
        this.emit('worker_up', worker);
        this.logger?.info({ id }, 'worker back up');
      }
    }
    worker.lastSeen = Date.now();
    return worker;
  }

  heartbeat(payload) {
    const worker = this.upsert(payload);
    if (!worker) return null;
    worker.lastSeen = Date.now();
    worker.status = 'up';
    worker.live = Number(payload.live ?? payload.sessions?.length ?? 0);
    worker.connected = Number(payload.connected ?? 0);
    worker.waiting = Number(payload.waiting ?? 0);

    const next = new Map();
    for (const session of payload.sessions || []) {
      if (!session?.number) continue;
      next.set(session.number, {
        number: session.number,
        status: session.status,
        ticket: session.ticket || null,
        connectedAt: session.connectedAt || null,
        createdAt: session.createdAt || null
      });
      if (session.ticket) this.tickets.set(session.ticket, { workerId: worker.id, number: session.number });
    }
    for (const [ticket, entry] of [...this.tickets]) {
      if (entry.workerId === worker.id && !next.has(entry.number)) this.tickets.delete(ticket);
    }
    worker.sessions = next;
    this._wakeWaiters();
    this.emit('heartbeat', worker);
    return worker;
  }

  getWorker(id) {
    return this.workers.get(id) || null;
  }

  workerCount() {
    return [...this.workers.values()].filter((w) => w.status === 'up').length;
  }

  totalCap() {
    const sum = [...this.workers.values()]
      .filter((w) => w.status === 'up')
      .reduce((total, w) => total + w.cap, 0);
    if (this.maxTotalSessions > 0) return Math.min(sum, this.maxTotalSessions);
    return sum;
  }

  used() {
    return [...this.workers.values()]
      .filter((w) => w.status === 'up')
      .reduce((total, w) => total + w.live, 0);
  }

  remaining() {
    return Math.max(0, this.totalCap() - this.used());
  }

  stats() {
    return {
      cap: this.totalCap(),
      used: this.used(),
      remaining: this.remaining(),
      workers: this.workerCount(),
      workersTotal: this.workers.size
    };
  }

  pickWorker() {
    const candidates = [...this.workers.values()]
      .filter((w) => w.status === 'up' && w.live < w.cap)
      .sort((a, b) => a.live / a.cap - b.live / b.cap || a.live - b.live);
    return candidates[0] || null;
  }

  sessionByNumber(number) {
    for (const worker of this.workers.values()) {
      if (worker.status !== 'up') continue;
      const session = worker.sessions.get(String(number));
      if (session) return { workerId: worker.id, worker, session };
    }
    return null;
  }

  recordTicket(ticket, workerId, number) {
    this.tickets.set(ticket, { workerId, number });
  }

  ticketEntry(ticket) {
    return this.tickets.get(String(ticket || '')) || null;
  }

  dropTicket(ticket) {
    this.tickets.delete(String(ticket || ''));
  }

  allSessions() {
    const rows = [];
    for (const worker of this.workers.values()) {
      for (const session of worker.sessions.values()) {
        rows.push({
          workerId: worker.id,
          workerLabel: worker.label,
          workerStatus: worker.status,
          ...session
        });
      }
    }
    return rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  workerList() {
    const now = Date.now();
    return [...this.workers.values()].map((worker) => ({
      id: worker.id,
      label: worker.label,
      url: worker.url,
      status: worker.status,
      cap: worker.cap,
      live: worker.live,
      connected: worker.connected,
      waiting: worker.waiting,
      lastSeenMsAgo: now - worker.lastSeen
    }));
  }

  checkStale() {
    const now = Date.now();
    for (const worker of this.workers.values()) {
      if (worker.status === 'up' && now - worker.lastSeen > this.workerStaleMs) {
        worker.status = 'down';
        this.logger?.warn({ id: worker.id, live: worker.live }, 'worker missed heartbeats, marking down');
        this.emit('worker_down', worker);
      }
    }
    this._wakeWaiters();
  }

  async waitForCapacity(timeoutMs) {
    if (this.remaining() > 0) return true;
    return new Promise((resolve) => {
      const waiter = { resolve };
      waiter.timer = setTimeout(() => {
        this.waiters.delete(waiter);
        resolve(false);
      }, timeoutMs);
      waiter.timer.unref?.();
      this.waiters.add(waiter);
    });
  }

  _wakeWaiters() {
    if (this.remaining() <= 0) return;
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(true);
    }
    this.waiters.clear();
  }

  close() {
    clearInterval(this.sweeper);
    for (const waiter of this.waiters) clearTimeout(waiter.timer);
    this.waiters.clear();
  }
}
