import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { Registry } from '../src/coordinator/registry.js';
import { PairingService } from '../src/coordinator/service.js';
import { ManagementStore } from '../src/coordinator/management.js';
import { createCoordinatorServer } from '../src/coordinator/http.js';

const WORKER_SECRET = 'test-worker-secret';
const COORD_TOKEN = 'test-coord-token';
const logger = { info() {}, warn() {}, error() {} };

/** ووركر وهمي بيحاكي نفس الـ API بتاع الووركر الحقيقي */
function fakeWorker({ id = 'w1', label = 'oracle-arm-1', cap = 2 } = {}) {
  const sessions = new Map();
  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => {
    if (req.get('authorization') !== `Bearer ${WORKER_SECRET}`) return res.status(401).json({ ok: false, code: 'unauthorized' });
    next();
  };

  app.post('/worker/sessions', auth, (req, res) => {
    const { number, ticket } = req.body;
    if (sessions.size >= cap) return res.status(503).json({ ok: false, code: 'full', message: 'مليان' });
    const record = { number, ticket, status: 'waiting_for_code', code: 'ABCD-1234', settings: { markOnline: false, autoReconnect: true, notifyOnDrop: false }, messageCount: 0 };
    sessions.set(number, record);
    res.json({ ok: true, ticket, number: `+${number.slice(0, 3)}••••${number.slice(-3)}`, status: record.status, code: record.code, codeExpiresAt: Date.now() + 120000, stats: { messages: 0, reconnects: 0, uptimeSeconds: 0 }, settings: record.settings });
  });

  app.get('/worker/sessions/:number', auth, (req, res) => {
    const record = sessions.get(req.params.number);
    if (!record) return res.status(404).json({ ok: false, code: 'not_found' });
    res.json({ ok: true, ticket: record.ticket, number: `+${record.number.slice(0, 3)}••••${record.number.slice(-3)}`, status: record.status, code: record.code, stats: { messages: record.messageCount, reconnects: 0, uptimeSeconds: 60 }, settings: record.settings });
  });

  app.post('/worker/sessions/:number/settings', auth, (req, res) => {
    const record = sessions.get(req.params.number);
    if (!record) return res.status(404).json({ ok: false, code: 'not_found' });
    record.settings = { ...record.settings, ...(req.body.settings || {}) };
    res.json({ ok: true, status: record.status, settings: record.settings, stats: { messages: 0, reconnects: 0, uptimeSeconds: 60 } });
  });

  app.post('/worker/sessions/:number/disconnect', auth, (req, res) => {
    sessions.delete(req.params.number);
    res.json({ ok: true });
  });

  return { app, sessions, id, label, cap };
}

let coordinatorServer;
let workerServer;
let worker;
let base;
let registry;
let management;

before(async () => {
  registry = new Registry({ maxTotalSessions: 0, workerStaleMs: 60000, logger });
  management = new ManagementStore({ file: '/tmp/arcane-test-data/management.json', logger });
  await management.init();
  const service = new PairingService({ registry, config: { workerSecret: WORKER_SECRET, queueTimeoutMs: 500 }, logger, management });

  worker = fakeWorker({ cap: 50 });
  workerServer = http.createServer(worker.app);
  await new Promise((r) => workerServer.listen(0, '127.0.0.1', r));
  const workerUrl = `http://127.0.0.1:${workerServer.address().port}`;

  const app = createCoordinatorServer({
    registry,
    service,
    config: { adminToken: 'admin-token', coordinatorToken: COORD_TOKEN, workerSecret: WORKER_SECRET, trustProxy: false, rateLimitPer10Min: 1000 },
    logger
  });
  coordinatorServer = http.createServer(app);
  await new Promise((r) => coordinatorServer.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${coordinatorServer.address().port}`;

  // تسجيل الووركر
  await fetch(`${base}/internal/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${COORD_TOKEN}` },
    body: JSON.stringify({ id: worker.id, label: worker.label, url: workerUrl, cap: worker.cap, live: 0, sessions: [] })
  });
});

after(async () => {
  registry.close();
  await new Promise((r) => coordinatorServer.close(r));
  await new Promise((r) => workerServer.close(r));
});

const post = (path, body, headers = {}) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body || {})
  });

test('التوزيع بيروح للووركر وبيرجع بيانات الإدارة مرة واحدة', async () => {
  const res = await post('/api/pair', { number: '201000000001' });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.status, 'waiting_for_code');
  assert.equal(data.worker.label, 'oracle-arm-1');
  assert.ok(data.credentials.sessionId);
  assert.ok(data.credentials.secret.length > 20);
});

test('الووركر بيظهر في الإحصائيات', async () => {
  const res = await fetch(base + '/api/stats');
  const data = await res.json();
  assert.equal(data.cap, 50); // مجموع سقف الووركرز
  assert.equal(data.workers, 1);
});

test('صفحة الإدارة بتفتح بالسر وبس', async () => {
  const pair = await (await post('/api/pair', { number: '201000000002' })).json();
  const { sessionId, secret } = pair.credentials;

  const ok = await post('/api/manage/status', { sessionId, secret });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.status, 'waiting_for_code');
  assert.equal(data.sessionId, sessionId);

  const badSecret = await post('/api/manage/status', { sessionId, secret: 'wrong' });
  assert.equal(badSecret.status, 401);

  const noSecret = await post('/api/manage/status', { sessionId });
  assert.equal(noSecret.status, 401);

  const badId = await post('/api/manage/status', { sessionId: 'nope', secret });
  assert.equal(badId.status, 401);
});

test('سر جلسة تانية مش بيفتح جلسة غيرها', async () => {
  const a = await (await post('/api/pair', { number: '201000000003' })).json();
  const b = await (await post('/api/pair', { number: '201000000004' })).json();
  const cross = await post('/api/manage/status', { sessionId: a.credentials.sessionId, secret: b.credentials.secret });
  assert.equal(cross.status, 401);
});

test('الإعدادات بتتحفظ وبترجع', async () => {
  const pair = await (await post('/api/pair', { number: '201000000005' })).json();
  const { sessionId, secret } = pair.credentials;
  const res = await post('/api/manage/settings', { sessionId, secret, settings: { markOnline: true } });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.settings.markOnline, true);
});

test('تجديد السر بيبطل القديم', async () => {
  const pair = await (await post('/api/pair', { number: '201000000006' })).json();
  const { sessionId, secret } = pair.credentials;
  const reset = await post('/api/manage/reset', { sessionId, secret });
  const data = await reset.json();
  assert.ok(data.secret && data.secret !== secret);

  const oldSecret = await post('/api/manage/status', { sessionId, secret });
  assert.equal(oldSecret.status, 401);
  const newSecret = await post('/api/manage/status', { sessionId, secret: data.secret });
  assert.equal(newSecret.status, 200);
});

test('الأدمن محمي بالتوكن', async () => {
  const denied = await fetch(`${base}/api/admin/sessions`);
  assert.equal(denied.status, 401);
  const ok = await fetch(`${base}/api/admin/sessions`, { headers: { 'x-admin-token': 'admin-token' } });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.ok(Array.isArray(data.sessions));
  assert.ok(data.workers.length >= 1);
});

test('لو الووركر وقع، الجلسة بتتقري worker_down', async () => {
  const pair = await (await post('/api/pair', { number: '201000000007' })).json();
  const { sessionId, secret } = pair.credentials;
  const live = registry.getWorker(worker.id);
  live.status = 'down';
  const res = await post('/api/manage/status', { sessionId, secret });
  const data = await res.json();
  assert.equal(data.status, 'worker_down');
  live.status = 'up';
});
