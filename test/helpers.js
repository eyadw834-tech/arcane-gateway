import { EventEmitter } from 'node:events';
import { SessionManager, STATUS } from '../src/worker/manager.js';

/**
 * مدير وهمي: نفس منطق السقف والطابور والتذاكر، بس من غير سوكيت واتساب حقيقي.
 * عشان نختبر المنطق من غير نت.
 */
export class FakeManager extends SessionManager {
  constructor(overrides = {}) {
    super({
      maxSessions: 2,
      queueMax: 2,
      queueTimeoutMs: 500,
      codeTtlMs: 120000,
      pairingTimeoutMs: 60000,
      sessionsDir: '/tmp/arcane-test-sessions',
      restoreSessions: false,
      ...overrides
    });
    this.failNext = null;
  }

  async init() {
    this.started = true;
  }

  async _start(record) {
    if (this.failNext) {
      const err = this.failNext;
      this.failNext = null;
      throw err;
    }
    record.registered = false;
    record.status = STATUS.waiting;
    record.code = `CODE-${record.number.slice(-4)}`;
    record.codeIssuedAt = Date.now();
    record.codeExpiresAt = Date.now() + this.config.codeTtlMs;
    this.emit('code', this._snapshot(record, { includeCode: true }));
  }

  async _teardown(record, opts) {
    // مفيش سوكيت ولا فولدر حقيقي في الاختبار
    const original = record.sock;
    record.sock = null;
    await super._teardown(record, opts);
    record.sock = original;
  }
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
