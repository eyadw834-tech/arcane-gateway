import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError, ERRORS } from '../shared/errors.js';
import { RateLimiter } from '../shared/util/rate-limit.js';
import { safeEqual } from '../shared/util/ticket.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '../../public');

export function createCoordinatorServer({ registry, service, config, logger }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  const limiter = new RateLimiter({ limit: config.rateLimitPer10Min, windowMs: 10 * 60 * 1000 });
  const manageLimiter = new RateLimiter({ limit: 40, windowMs: 10 * 60 * 1000 });

  const manageGuard = (req, res, next) => {
    const { allowed, retryAfterMs } = manageLimiter.consume(req.ip || 'unknown');
    if (!allowed) {
      res.set('Retry-After', String(Math.ceil((retryAfterMs || 60000) / 1000)));
      return next(ERRORS.rateLimited());
    }
    return next();
  };

  const bearer = (req) => {
    const header = req.get('authorization') || '';
    return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  };

  const adminTokenFrom = (req) => bearer(req) || req.get('x-admin-token') || req.query.token || '';

  const requireAdmin = (req, res, next) => {
    if (!config.adminToken) return next(ERRORS.adminDisabled());
    const token = adminTokenFrom(req);
    if (!token || !safeEqual(token, config.adminToken)) return next(ERRORS.unauthorized());
    return next();
  };

  const requireCoordinatorToken = (req, res, next) => {
    if (!config.coordinatorToken) return next(new AppError('not_configured', 503, 'COORDINATOR_TOKEN فاضي'));
    const token = bearer(req);
    if (!token || !safeEqual(token, config.coordinatorToken)) return next(ERRORS.unauthorized());
    return next();
  };

  // ---------------------------------------------------------------- عام

  app.get('/healthz', (req, res) => {
    res.json({ ok: true, ...registry.stats() });
  });

  app.get('/api/stats', (req, res) => {
    const { cap, used, remaining, workers } = registry.stats();
    res.json({ ok: true, cap, used, remaining, workers });
  });

  app.post('/api/pair', async (req, res) => {
    const ip = req.ip || 'unknown';
    const { allowed, retryAfterMs } = limiter.consume(ip);
    if (!allowed) {
      res.set('Retry-After', String(Math.ceil((retryAfterMs || 60000) / 1000)));
      throw ERRORS.rateLimited();
    }
    const { number } = req.body ?? {};
    const result = await service.pair(number, { surface: 'web' });
    res.json({ ok: true, ...result });
  });

  app.get('/api/session', async (req, res) => {
    const result = await service.status(req.query.ticket);
    res.json({ ok: true, ...result });
  });

  app.post('/api/session/refresh-code', async (req, res) => {
    const result = await service.refresh(req.body?.ticket);
    res.json({ ok: true, ...result });
  });

  app.post('/api/session/disconnect', async (req, res) => {
    const result = await service.disconnect(req.body?.ticket);
    res.json({ ok: true, ...result });
  });

  // ------------------------------------------- إدارة الجلسة (بسر الجلسة)

  app.post('/api/manage/status', manageGuard, async (req, res) => {
    const result = await service.manageStatus({
      sessionId: req.body?.sessionId,
      secret: req.body?.secret
    });
    res.json({ ok: true, ...result });
  });

  app.post('/api/manage/settings', manageGuard, async (req, res) => {
    const result = await service.manageSettings({
      sessionId: req.body?.sessionId,
      secret: req.body?.secret,
      settings: req.body?.settings
    });
    res.json({ ok: true, ...result });
  });

  app.post('/api/manage/disconnect', manageGuard, async (req, res) => {
    const result = await service.manageDisconnect({
      sessionId: req.body?.sessionId,
      secret: req.body?.secret
    });
    res.json({ ok: true, ...result });
  });

  app.post('/api/manage/reset', manageGuard, async (req, res) => {
    const result = await service.manageReset({
      sessionId: req.body?.sessionId,
      secret: req.body?.secret
    });
    res.json({ ok: true, ...result });
  });

  // ---------------------------------------------------------------- أدمن

  app.get('/api/admin/sessions', requireAdmin, async (req, res) => {
    res.json({ ok: true, ...(await service.overview()) });
  });

  app.post('/api/admin/sessions/:number/kill', requireAdmin, async (req, res) => {
    const number = String(req.params.number || '').replace(/\D/g, '');
    const result = await service.kill(number);
    logger.info({ number: number.slice(0, 3) + '***', worker: result.worker }, 'session killed by admin');
    res.json({ ok: true, ...result });
  });

  // -------------------------------------------------------------- داخلي

  app.post('/internal/register', requireCoordinatorToken, (req, res) => {
    const worker = registry.heartbeat(req.body ?? {});
    if (!worker) return res.status(400).json({ ok: false, code: 'bad_worker', message: 'worker id مطلوب' });
    res.json({ ok: true, ...registry.stats() });
  });

  app.post('/internal/heartbeat', requireCoordinatorToken, (req, res) => {
    const worker = registry.heartbeat(req.body ?? {});
    if (!worker) return res.status(400).json({ ok: false, code: 'bad_worker', message: 'worker id مطلوب' });
    res.json({ ok: true, ...registry.stats() });
  });

  app.post('/internal/events', requireCoordinatorToken, (req, res) => {
    const { workerId, type, session } = req.body ?? {};
    if (!workerId || !type) return res.status(400).json({ ok: false, code: 'bad_event' });
    registry.emit('session_event', { workerId, type, session: session || {} });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- ستاتيك

  app.use(express.static(publicDir, { extensions: ['html'], maxAge: '5m' }));
  app.get('/admin', (req, res) => res.sendFile(path.join(publicDir, 'admin.html')));
  app.get('/manage', (req, res) => res.sendFile(path.join(publicDir, 'manage.html')));

  app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/internal/')) return next(ERRORS.notFound());
    return res.status(404).sendFile(path.join(publicDir, '404.html'), (err) => {
      if (err) res.status(404).send('Not found');
    });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof AppError) {
      return res.status(err.httpStatus).json({ ok: false, code: err.code, message: err.message });
    }
    logger.error({ err: err.message, stack: err.stack }, 'unhandled http error');
    return res.status(500).json({ ok: false, code: 'internal', message: 'حصل خطأ غير متوقع، جرب تاني' });
  });

  return app;
}
