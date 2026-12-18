import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

/**
 * مخزن بيانات دخول إدارة الجلسات.
 * السر بيتولد هنا، بيترجع للناس مرة واحدة، ومش بنحفظ غير الهاش.
 */
export class ManagementStore {
  constructor({ file, logger }) {
    this.file = file;
    this.logger = logger;
    this.records = new Map(); // sessionId -> record
    this.byNumber = new Map(); // number -> sessionId
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      for (const record of Object.values(parsed)) {
        this.records.set(record.sessionId, record);
        this.byNumber.set(record.number, record.sessionId);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') this.logger?.warn({ err: err.message }, 'could not read management store');
    }
  }

  async _persist() {
    const data = Object.fromEntries(this.records);
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(tmp, this.file);
  }

  /** بيصدر سر جديد لرقم. أي سر قديم لنفس الرقم بيتلغي. */
  async issue({ workerId, number }) {
    const previous = this.byNumber.get(number);
    if (previous) this.records.delete(previous);

    const sessionId = crypto.randomBytes(12).toString('base64url');
    const secret = crypto.randomBytes(32).toString('base64url');
    const record = {
      sessionId,
      secretHash: sha256(secret),
      workerId,
      number,
      createdAt: Date.now(),
      rotatedAt: null,
      lastUsedAt: null
    };
    this.records.set(sessionId, record);
    this.byNumber.set(number, sessionId);
    await this._persist();
    return { sessionId, secret };
  }

  async verify(sessionId, secret) {
    const record = this.records.get(String(sessionId || ''));
    if (!record || !secret) return null;
    const candidate = Buffer.from(sha256(secret));
    const stored = Buffer.from(record.secretHash);
    if (candidate.length !== stored.length || !crypto.timingSafeEqual(candidate, stored)) return null;
    record.lastUsedAt = Date.now();
    return record;
  }

  async rotate(sessionId, secret) {
    const record = await this.verify(sessionId, secret);
    if (!record) return null;
    const next = crypto.randomBytes(32).toString('base64url');
    record.secretHash = sha256(next);
    record.rotatedAt = Date.now();
    await this._persist();
    return { sessionId: record.sessionId, secret: next };
  }

  async drop(sessionId) {
    const record = this.records.get(String(sessionId || ''));
    if (!record) return false;
    this.records.delete(record.sessionId);
    if (this.byNumber.get(record.number) === record.sessionId) this.byNumber.delete(record.number);
    await this._persist();
    return true;
  }

  async dropByNumber(number) {
    const sessionId = this.byNumber.get(String(number));
    if (!sessionId) return false;
    return this.drop(sessionId);
  }

  get(sessionId) {
    return this.records.get(String(sessionId || '')) || null;
  }
}
