import http from 'node:http';
import { createLogger } from '../shared/logger.js';
import { SessionManager } from './manager.js';
import { createWorkerServer } from './server.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startWorker({ config, logger = createLogger(config.logLevel, `worker:${config.id}`) }) {
  const manager = new SessionManager(config);
  await manager.init();
  const restored = await manager.restoreSessions();
  logger.info({ ...manager.stats(), restored }, 'worker sessions ready');

  const app = createWorkerServer({ manager, config });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(config.port, config.host, resolve));
  logger.info({ port: config.port, id: config.id, label: config.label }, 'worker http listening');

  const linked = Boolean(config.coordinatorUrl && config.coordinatorToken && config.secret);
  let registered = false;

  const payload = () => ({
    id: config.id,
    label: config.label,
    url: config.publicUrl,
    cap: manager.cap,
    ...manager.stats(),
    sessions: manager.sessionsForSync()
  });

  const post = async (path, body) => {
    const res = await fetch(config.coordinatorUrl + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.coordinatorToken}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`coordinator ${path} -> ${res.status}`);
    return res.json().catch(() => ({}));
  };

  const register = async () => {
    try {
      await post('/internal/register', payload());
      if (!registered) logger.info({ coordinator: config.coordinatorUrl }, 'registered with coordinator');
      registered = true;
    } catch (err) {
      if (registered) logger.warn({ err: err.message }, 'lost coordinator registration');
      registered = false;
    }
  };

  const heartbeat = async () => {
    if (!registered) return;
    try {
      await post('/internal/heartbeat', payload());
    } catch (err) {
      logger.warn({ err: err.message }, 'heartbeat failed');
      registered = false;
    }
  };

  const pushEvent = async (type, session) => {
    if (!linked) return;
    try {
      await post('/internal/events', { workerId: config.id, type, session });
    } catch {
      /* الكوردينيتور مش متاح — الهارتبيت هيلحق */
    }
  };

  manager.on('code', (snap) => pushEvent('code', snap));
  manager.on('connected', (snap) => pushEvent('connected', snap));
  manager.on('logged_out', (data) => pushEvent('logged_out', data));
  manager.on('replaced', (data) => pushEvent('replaced', data));
  manager.on('failed', (data) => pushEvent('failed', data));
  manager.on('expired', (data) => pushEvent('expired', data));
  manager.on('disconnected', (data) => pushEvent('disconnected', data));

  let heartbeatTimer = null;
  let registerTimer = null;

  if (linked) {
    await register();
    heartbeatTimer = setInterval(heartbeat, config.heartbeatIntervalMs);
    heartbeatTimer.unref?.();
    registerTimer = setInterval(() => {
      if (!registered) register();
    }, Math.max(5000, config.heartbeatIntervalMs));
    registerTimer.unref?.();
  } else {
    logger.info('worker running standalone (no coordinator link configured)');
  }

  const stop = async () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (registerTimer) clearInterval(registerTimer);
    await manager.shutdown();
    await new Promise((resolve) => server.close(resolve));
  };

  return { manager, server, stop, get registered() { return registered; } };
}

export { sleep };
