import 'dotenv/config';

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
};

export const coordinatorConfig = {
  port: int(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),

  adminToken: process.env.ADMIN_TOKEN || '',
  telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramAdminId: String(process.env.TELEGRAM_ADMIN_ID || '').trim(),

  coordinatorToken: process.env.COORDINATOR_TOKEN || '',
  workerSecret: process.env.WORKER_SECRET || '',

  // 0 = مجموع سقف الووركرز زي ما هو
  maxTotalSessions: int(process.env.MAX_TOTAL_SESSIONS, 30),
  queueMax: int(process.env.QUEUE_MAX, 20),
  queueTimeoutMs: int(process.env.QUEUE_TIMEOUT_MS, 120000),
  workerStaleMs: Math.max(10000, int(process.env.WORKER_STALE_MS, 45000)),

  trustProxy: bool(process.env.TRUST_PROXY, true),
  rateLimitPer10Min: int(process.env.RATE_LIMIT_PER_10MIN, 5),
  logLevel: process.env.LOG_LEVEL || 'info',

  embeddedWorker: bool(process.env.EMBEDDED_WORKER, true),
  managementFile: process.env.MANAGEMENT_FILE || './data/management.json'
};
