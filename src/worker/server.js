import express from 'express';
import { AppError, ERRORS } from '../shared/errors.js';
import { safeEqual } from '../shared/util/ticket.js';

export function createWorkerServer({ manager, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  const auth = (req, res, next) => {
    const header = req.get('authorization') || '';
    const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    if (!config.secret || !token || !safeEqual(token, config.secret)) return next(ERRORS.unauthorized());
    return next();
  };

  app.get('/worker/health', auth, (req, res) => {
    res.json({ ok: true, id: config.id, label: config.label, cap: manager.cap, ...manager.stats() });
  });

  app.get('/worker/sessions', auth, (req, res) => {
    res.json({ ok: true, sessions: manager.adminList() });
  });

  app.post('/worker/sessions', auth, async (req, res) => {
    const { number, ticket, chatId, surface } = req.body ?? {};
    const { record, reused } = await manager.requestPairing(number, {
      ticket,
      chatId,
      surface: surface || 'coordinator'
    });
    res.json({ ok: true, reused, ...manager.snapshotFor(record, { includeCode: true }) });
  });

  app.get('/worker/sessions/:number', auth, (req, res) => {
    const record = manager.getByNumber(String(req.params.number || '').replace(/\D/g, ''));
    if (!record) throw ERRORS.notFound();
    res.json({ ok: true, ...manager.snapshotFor(record, { includeCode: true }) });
  });

  app.post('/worker/sessions/:number/refresh-code', auth, async (req, res) => {
    const record = manager.getByNumber(String(req.params.number || '').replace(/\D/g, ''));
    if (!record) throw ERRORS.notFound();
    await manager.refreshCode(record);
    res.json({ ok: true, ...manager.snapshotFor(record, { includeCode: true }) });
  });

  app.post('/worker/sessions/:number/settings', auth, async (req, res) => {
    const number = String(req.params.number || '').replace(/\D/g, '');
    const record = await manager.updateSettings(number, req.body?.settings || {});
    if (!record) throw ERRORS.notFound();
    res.json({ ok: true, ...manager.snapshotFor(record, { includeCode: true }) });
  });

  app.post('/worker/sessions/:number/disconnect', auth, async (req, res) => {
    const number = String(req.params.number || '').replace(/\D/g, '');
    const record = await manager.disconnect(number, { deleteSession: true });
    if (!record) throw ERRORS.notFound();
    res.json({ ok: true, status: 'disconnected' });
  });

  app.use((err, req, res, next) => {
    if (err instanceof AppError) {
      return res.status(err.httpStatus).json({ ok: false, code: err.code, message: err.message });
    }
    return res.status(500).json({ ok: false, code: 'internal', message: 'worker error' });
  });

  return app;
}
