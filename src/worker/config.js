import 'dotenv/config';
import os from 'node:os';
import path from 'node:path';
import { buildWelcomeText } from '../shared/welcome.js';

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
};

const port = int(process.env.WORKER_PORT, 4000);

const categories = String(process.env.BOT_CATEGORIES || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const welcomeText =
  String(process.env.WELCOME_TEXT || '').trim() ||
  buildWelcomeText({
    botName: process.env.BOT_NAME || 'ARCANE',
    whatItDoes: process.env.BOT_PITCH || '',
    categories,
    menuCommand: process.env.BOT_MENU_COMMAND || '',
    developerName: process.env.DEVELOPER_NAME || '',
    channelLink: process.env.CHANNEL_LINK || ''
  });

export const workerConfig = {
  id: (process.env.WORKER_ID || os.hostname()).trim(),
  label: (process.env.WORKER_LABEL || process.env.WORKER_ID || os.hostname()).trim(),
  port,
  host: process.env.WORKER_HOST || '0.0.0.0',
  publicUrl: (process.env.WORKER_PUBLIC_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, ''),
  secret: process.env.WORKER_SECRET || '',
  coordinatorUrl: (process.env.COORDINATOR_URL || '').replace(/\/+$/, ''),
  coordinatorToken: process.env.COORDINATOR_TOKEN || '',

  maxSessions: Math.max(1, int(process.env.MAX_SESSIONS, 20)),
  queueMax: int(process.env.QUEUE_MAX, 10),
  queueTimeoutMs: int(process.env.QUEUE_TIMEOUT_MS, 120000),
  codeTtlMs: int(process.env.CODE_TTL_MS, 120000),
  pairingTimeoutMs: int(process.env.PAIRING_TIMEOUT_MS, 600000),

  sessionsDir: path.resolve(process.env.SESSIONS_DIR || './sessions'),
  restoreSessions: bool(process.env.RESTORE_SESSIONS, true),
  heartbeatIntervalMs: Math.max(3000, int(process.env.HEARTBEAT_INTERVAL_MS, 10000)),
  logLevel: process.env.LOG_LEVEL || 'info',

  // رسالة الترحيب بعد الربط
  welcomeEnabled: bool(process.env.WELCOME_ENABLED, false),
  welcomeText,
  developerName: process.env.DEVELOPER_NAME || 'Eyad Wael',
  developerPhone: String(process.env.DEVELOPER_PHONE || '').replace(/\D/g, ''),
  defaultMarkOnline: bool(process.env.DEFAULT_MARK_ONLINE, false)
};
