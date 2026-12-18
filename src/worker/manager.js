import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import { ERRORS } from '../shared/errors.js';
import { createLogger, silentBaileysLogger } from '../shared/logger.js';

const logger = createLogger(process.env.LOG_LEVEL || 'info', 'worker');
import { maskNumber, normalizeNumber } from '../shared/util/phone.js';
import { newTicket } from '../shared/util/ticket.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const STATUS = {
  starting: 'starting',
  waiting: 'waiting_for_code',
  connected: 'connected',
  reconnecting: 'reconnecting',
  loggedOut: 'logged_out',
  disconnected: 'disconnected',
  expired: 'expired',
  failed: 'failed',
  replaced: 'replaced'
};

const MAX_RECONNECT = 3;

/**
 * مدير الجلسات: بروسيس واحد فيه كذا سوكيت Baileys، كل واحد في فولدر لوحده.
 * فيه سقف صارم للعدد + طابور، وأي جلسة بتتقفل بتنضف وراها.
 */
export class SessionManager extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.sessions = new Map(); // number -> record
    this.tickets = new Map(); // ticket -> number
    this.queue = []; // { number, resolve, reject, timer, enqueuedAt }
    this.waVersion = null;
    this.started = false;
  }

  async init() {
    await fs.mkdir(this.config.sessionsDir, { recursive: true, mode: 0o700 });
    try {
      const { version, isLatest } = await fetchLatestBaileysVersion();
      this.waVersion = version;
      logger.info({ version, isLatest }, 'baileys version resolved');
    } catch (err) {
      logger.warn({ err: err.message }, 'could not fetch latest baileys version, using library default');
    }
    this.started = true;
  }

  // ---------------------------------------------------------------- public API

  get cap() {
    return this.config.maxSessions;
  }

  stats() {
    let connected = 0;
    let waiting = 0;
    for (const record of this.sessions.values()) {
      if (record.status === STATUS.connected) connected += 1;
      if (record.status === STATUS.waiting) waiting += 1;
    }
    return {
      live: this.sessions.size,
      connected,
      waiting,
      queued: this.queue.length,
      cap: this.cap,
      capacityLeft: Math.max(0, this.cap - this.sessions.size)
    };
  }

  getByTicket(ticket) {
    if (!ticket) return null;
    const number = this.tickets.get(String(ticket));
    if (!number) return null;
    return this.sessions.get(number) || null;
  }

  getByNumber(number) {
    return this.sessions.get(String(number)) || null;
  }

  findByChatId(chatId) {
    const wanted = String(chatId);
    for (const record of this.sessions.values()) {
      if (record.chatId && String(record.chatId) === wanted) return record;
    }
    return null;
  }

  /**
   * بيطلب كود ربط لرقم. لو الرقم عنده جلسة شغالة بيرجّعها،
   * ولو الخدمة مليانة بيرمي خطأ "full".
   */
  async requestPairing(rawNumber, meta = {}) {
    const number = normalizeNumber(rawNumber);
    if (!number) throw ERRORS.invalidNumber();

    const existing = this.sessions.get(number);
    if (existing) {
      if (existing.status === STATUS.connected) {
        if (meta.chatId) existing.chatId = meta.chatId;
        return { record: existing, reused: true };
      }
      if (existing.status === STATUS.waiting) {
        if (meta.chatId) existing.chatId = meta.chatId;
        const stillValid = existing.code && existing.codeExpiresAt > Date.now();
        if (!stillValid) await this.refreshCode(existing);
        return { record: existing, reused: true };
      }
      if (existing.status === STATUS.starting || existing.status === STATUS.reconnecting) {
        if (meta.chatId) existing.chatId = meta.chatId;
        return { record: existing, reused: true };
      }
      // جلسة ميتة (فشلت أو انتهت) — ننضفها ونبدأ من جديد
      await this._teardown(existing, { deleteFiles: true, status: STATUS.disconnected });
    }

    await this._acquireSlot(number);

    const record = this._newRecord(number, meta);
    // نحجز المكان فورًا قبل أي await عشان السقف يفضل صارم
    this.sessions.set(number, record);
    this.tickets.set(record.ticket, number);

    try {
      await this._start(record, { withCode: true });
    } catch (err) {
      await this._teardown(record, { deleteFiles: true, status: STATUS.failed });
      throw err;
    }
    return { record, reused: false };
  }

  async refreshCode(record) {
    if (!record || !record.sock) throw ERRORS.notFound();
    if (record.status === STATUS.connected) throw ERRORS.alreadyConnected();
    return this._requestCode(record);
  }

  /** يقفل جلسة. deleteSession = يمسح فولدر الجلسة من الديسك كمان. */
  async disconnect(number, { deleteSession = true, status = STATUS.disconnected } = {}) {
    const record = this.sessions.get(String(number));
    if (!record) return null;
    record.stopRequested = true;
    try {
      if (record.sock) await record.sock.logout();
    } catch {
      // السوكيت ممكن يكون مقفول أصلاً — مش مشكلة
    }
    await this._teardown(record, { deleteFiles: deleteSession, status });
    this.emit('disconnected', { number: record.number, status, ticket: record.ticket, settings: record.settings });
    return record;
  }

  /** قائمة مختصرة للمزامنة مع الكوردينيتور. */
  sessionsForSync() {
    return [...this.sessions.values()].map((record) => ({
      number: record.number,
      ticket: record.ticket,
      status: record.status,
      connectedAt: record.connectedAt || null,
      createdAt: record.createdAt
    }));
  }

  /** للأدمن: كل الجلسات الحية بالأرقام الكاملة. */
  adminList() {
    return [...this.sessions.values()]
      .map((record) => ({
        number: record.number,
        status: record.status,
        surface: record.surface || 'web',
        createdAt: record.createdAt,
        connectedAt: record.connectedAt || null,
        codeIssuedAt: record.codeIssuedAt || null,
        reconnectAttempts: record.reconnectAttempts || 0
      }))
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async shutdown() {
    for (const record of [...this.sessions.values()]) {
      record.stopRequested = true;
      try {
        record.sock?.end?.(undefined);
      } catch {
        /* ignore */
      }
      this._clearPairingTimeout(record);
    }
    this.sessions.clear();
    this.tickets.clear();
  }

  // --------------------------------------------------------------- internals

  _newRecord(number, meta) {
    return {
      number,
      ticket: meta.ticket || newTicket(),
      status: STATUS.starting,
      surface: meta.surface || 'web',
      chatId: meta.chatId || null,
      createdAt: Date.now(),
      connectedAt: null,
      code: null,
      codeIssuedAt: null,
      codeExpiresAt: null,
      sock: null,
      registered: false,
      reconnectAttempts: 0,
      stopRequested: false,
      pairingTimer: null,
      messageCount: 0,
      welcomeSent: false,
      settings: {
        markOnline: Boolean(this.config.defaultMarkOnline),
        autoReconnect: true,
        notifyOnDrop: false
      }
    };
  }

  _snapshot(record, { includeCode = false } = {}) {
    return {
      ticket: record.ticket,
      number: maskNumber(record.number),
      status: record.status,
      code: includeCode && record.status === STATUS.waiting ? record.code : null,
      codeExpiresAt: record.code ? record.codeExpiresAt : null,
      connectedAt: record.connectedAt,
      createdAt: record.createdAt,
      cap: this.cap,
      capacityLeft: Math.max(0, this.cap - this.sessions.size),
      stats: {
        messages: record.messageCount || 0,
        reconnects: record.reconnectAttempts || 0,
        uptimeSeconds: record.connectedAt ? Math.round((Date.now() - record.connectedAt) / 1000) : 0
      },
      settings: record.settings || null
    };
  }

  snapshotFor(record, opts) {
    return this._snapshot(record, opts);
  }

  async _acquireSlot(number) {
    if (this.sessions.size < this.cap) return;
    if (this.queue.length >= this.config.queueMax) throw ERRORS.full();

    await new Promise((resolve, reject) => {
      const entry = { number, resolve, reject, enqueuedAt: Date.now() };
      entry.timer = setTimeout(() => {
        const idx = this.queue.indexOf(entry);
        if (idx !== -1) this.queue.splice(idx, 1);
        reject(ERRORS.full());
      }, this.config.queueTimeoutMs);
      entry.timer.unref?.();
      this.queue.push(entry);
      this.emit('queued', { number: maskNumber(number), position: this.queue.length });
      logger.info({ position: this.queue.length, cap: this.cap }, 'request queued, all slots busy');
    });
  }

  _releaseSlot() {
    const next = this.queue.shift();
    if (!next) return;
    clearTimeout(next.timer);
    next.resolve();
    logger.info({ remaining: this.queue.length }, 'slot freed, next request dequeued');
  }

  async _start(record, { withCode }) {
    const dir = path.join(this.config.sessionsDir, record.number);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });

    await this._loadSessionMeta(record, dir);

    const { state, saveCreds } = await useMultiFileAuthState(dir);
    record.registered = Boolean(state.creds?.registered);

    const sock = makeWASocket({
      ...(this.waVersion ? { version: this.waVersion } : {}),
      auth: state,
      logger: silentBaileysLogger,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: Boolean(record.settings?.markOnline),
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 25000,
      getMessage: async () => undefined
    });

    record.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('messages.upsert', (event) => {
      const count = Array.isArray(event?.messages) ? event.messages.length : 0;
      record.messageCount = (record.messageCount || 0) + count;
    });
    sock.ev.on('connection.update', (update) => {
      this._onConnectionUpdate(record, update).catch((err) => {
        logger.error({ err: err.message, number: maskNumber(record.number) }, 'connection update handler failed');
      });
    });

    if (withCode && !record.registered) {
      await this._requestCode(record);
    } else if (record.registered) {
      record.status = STATUS.reconnecting;
      this.emit('status', this._snapshot(record));
    }
  }

  async _requestCode(record) {
    let lastError = null;
    record.status = STATUS.starting;
    this.emit('status', this._snapshot(record));

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      try {
        if (!record.sock || record.stopRequested) throw new Error('socket closed before pairing');
        const code = await record.sock.requestPairingCode(record.number);
        if (!code) throw new Error('empty pairing code');

        record.code = code;
        record.codeIssuedAt = Date.now();
        record.codeExpiresAt = Date.now() + this.config.codeTtlMs;
        record.status = STATUS.waiting;
        this._armPairingTimeout(record);
        logger.info({ number: maskNumber(record.number) }, 'pairing code issued');
        this.emit('code', this._snapshot(record, { includeCode: true }));
        return code;
      } catch (err) {
        lastError = err;
        logger.warn(
          { attempt, number: maskNumber(record.number), err: err?.message },
          'pairing code request failed, retrying'
        );
        await sleep(1200 * attempt);
      }
    }
    throw ERRORS.pairingFailed(lastError?.message);
  }

  _armPairingTimeout(record) {
    this._clearPairingTimeout(record);
    record.pairingTimer = setTimeout(() => {
      if (record.status === STATUS.waiting || record.status === STATUS.starting) {
        logger.info({ number: maskNumber(record.number) }, 'pairing window expired, freeing slot');
        record.stopRequested = true;
        this._teardown(record, { deleteFiles: true, status: STATUS.expired }).catch(() => {});
        this.emit('expired', { number: record.number, ticket: record.ticket, settings: record.settings });
      }
    }, this.config.pairingTimeoutMs);
    record.pairingTimer.unref?.();
  }

  _clearPairingTimeout(record) {
    if (record.pairingTimer) {
      clearTimeout(record.pairingTimer);
      record.pairingTimer = null;
    }
  }

  async _onConnectionUpdate(record, update) {
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      record.status = STATUS.connected;
      record.connectedAt = Date.now();
      record.code = null;
      record.codeExpiresAt = null;
      record.reconnectAttempts = 0;
      this._clearPairingTimeout(record);
      logger.info({ number: maskNumber(record.number) }, 'session connected');
      this.emit('connected', this._snapshot(record));
      this._sendWelcome(record).catch((err) =>
        logger.warn({ err: err.message, number: maskNumber(record.number) }, 'welcome message failed')
      );
      return;
    }

    if (connection !== 'close') return;

    const statusCode =
      lastDisconnect?.error?.output?.statusCode ?? lastDisconnect?.error?.statusCode ?? null;
    const reason = DisconnectReason[statusCode] || 'unknown';

    if (record.stopRequested) {
      await this._teardown(record, { deleteFiles: true, status: STATUS.disconnected });
      return;
    }

    logger.info(
      { number: maskNumber(record.number), reason, statusCode },
      'connection closed'
    );

    if (statusCode === DisconnectReason.loggedOut) {
      await this._teardown(record, { deleteFiles: true, status: STATUS.loggedOut });
      this.emit('logged_out', { number: record.number, ticket: record.ticket, settings: record.settings });
      return;
    }

    if (statusCode === DisconnectReason.connectionReplaced) {
      await this._teardown(record, { deleteFiles: true, status: STATUS.replaced });
      this.emit('replaced', { number: record.number, ticket: record.ticket, settings: record.settings });
      return;
    }

    if (!record.registered) {
      // لسه ما اتربطش خالص — مفيش فايدة من إعادة المحاولة
      await this._teardown(record, { deleteFiles: true, status: STATUS.failed });
      this.emit('failed', { number: record.number, ticket: record.ticket, settings: record.settings });
      return;
    }

    if (record.settings && record.settings.autoReconnect === false) {
      await this._teardown(record, { deleteFiles: false, status: STATUS.disconnected });
      this.emit('disconnected', { number: record.number });
      return;
    }

    if (record.reconnectAttempts >= MAX_RECONNECT) {
      await this._teardown(record, { deleteFiles: false, status: STATUS.failed });
      this.emit('failed', { number: record.number, ticket: record.ticket, settings: record.settings });
      return;
    }

    record.reconnectAttempts += 1;
    record.status = STATUS.reconnecting;
    record.sock = null;
    this.emit('status', this._snapshot(record));
    await sleep(2000 * record.reconnectAttempts);
    if (record.stopRequested) return;
    try {
      await this._start(record, { withCode: false });
    } catch (err) {
      logger.error({ err: err.message }, 'reconnect failed');
      await this._teardown(record, { deleteFiles: false, status: STATUS.failed });
      this.emit('failed', { number: record.number, ticket: record.ticket, settings: record.settings });
    }
  }

  async _loadSessionMeta(record, dir) {
    try {
      const raw = await fs.readFile(path.join(dir, 'gateway-meta.json'), 'utf8');
      const meta = JSON.parse(raw);
      if (meta?.settings && typeof meta.settings === 'object') {
        record.settings = { ...record.settings, ...meta.settings };
      }
      record.welcomeSent = Boolean(meta?.welcomeSent);
    } catch {
      /* أول مرة — مفيش ميتا */
    }
  }

  async _saveSessionMeta(record) {
    const dir = path.join(this.config.sessionsDir, record.number);
    const payload = { settings: record.settings, welcomeSent: record.welcomeSent };
    try {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(dir, 'gateway-meta.json'), JSON.stringify(payload, null, 2), { mode: 0o600 });
    } catch (err) {
      logger.warn({ err: err.message }, 'could not save session meta');
    }
  }

  async updateSettings(number, patch) {
    const record = this.sessions.get(String(number));
    if (!record) return null;
    const next = { ...record.settings };
    for (const key of ['markOnline', 'autoReconnect', 'notifyOnDrop']) {
      if (typeof patch?.[key] === 'boolean') next[key] = patch[key];
    }
    record.settings = next;
    await this._saveSessionMeta(record);
    return record;
  }

  async _sendWelcome(record) {
    if (!this.config.welcomeEnabled || record.welcomeSent || !record.sock) return;
    const text = this.config.welcomeText;
    if (!text) return;
    const jid = `${record.number}@s.whatsapp.net`;
    await record.sock.sendMessage(jid, { text });
    if (this.config.developerPhone) {
      const vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${this.config.developerName}`,
        'ORG:ARCANE',
        `TEL;type=CELL;type=VOICE;waid=${this.config.developerPhone}:+${this.config.developerPhone}`,
        'END:VCARD'
      ].join('\n');
      await record.sock.sendMessage(jid, {
        contacts: {
          displayName: this.config.developerName,
          contacts: [{ vcard }]
        }
      });
    }
    record.welcomeSent = true;
    await this._saveSessionMeta(record);
    logger.info({ number: maskNumber(record.number) }, 'welcome message sent');
  }

  async _teardown(record, { deleteFiles, status }) {
    this._clearPairingTimeout(record);
    record.stopRequested = true;
    const sock = record.sock;
    record.sock = null;
    if (sock) {
      try {
        sock.end?.(undefined);
      } catch {
        /* ignore */
      }
    }
    record.status = status;
    record.code = null;
    record.codeExpiresAt = null;

    if (this.sessions.get(record.number) === record) {
      this.sessions.delete(record.number);
      this.tickets.delete(record.ticket);
      this._releaseSlot();
    }

    if (deleteFiles) {
      const dir = path.join(this.config.sessionsDir, record.number);
      try {
        await fs.rm(dir, { recursive: true, force: true });
        logger.info({ number: maskNumber(record.number) }, 'session folder removed');
      } catch (err) {
        logger.warn({ err: err.message }, 'could not remove session folder');
      }
    }
  }

  /** بعد إعادة تشغيل السيرفر: نرجّع الجلسات المحفوظة اللي عليها creds. */
  async restoreSessions() {
    if (!this.config.restoreSessions) return { restored: 0, skipped: 0 };
    let entries = [];
    try {
      entries = await fs.readdir(this.config.sessionsDir, { withFileTypes: true });
    } catch {
      return { restored: 0, skipped: 0 };
    }

    let restored = 0;
    let skipped = 0;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const number = entry.name;
      if (!/^\d{8,15}$/.test(number)) continue;
      const credsPath = path.join(this.config.sessionsDir, number, 'creds.json');
      try {
        const raw = await fs.readFile(credsPath, 'utf8');
        const creds = JSON.parse(raw);
        // جلسة اتقفلت قبل ما الربط يخلص: مفيش فايدة منها، بنشيلها
        if (!creds?.registered) {
          await fs.rm(path.join(this.config.sessionsDir, number), { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (this.sessions.size >= this.cap) {
        skipped += 1;
        continue;
      }
      const record = this._newRecord(number, { surface: 'restore' });
      this.sessions.set(number, record);
      this.tickets.set(record.ticket, number);
      try {
        await this._start(record, { withCode: false });
        restored += 1;
      } catch (err) {
        logger.warn({ err: err.message, number: maskNumber(number) }, 'restore failed');
        await this._teardown(record, { deleteFiles: false, status: STATUS.failed });
        skipped += 1;
      }
    }
    if (restored || skipped) {
      logger.info({ restored, skipped, cap: this.cap }, 'sessions restored from disk');
    }
    return { restored, skipped };
  }
}
