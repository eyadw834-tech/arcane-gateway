import pino from 'pino';

export function createLogger(level = 'info', name) {
  return pino({
    level,
    base: undefined,
    name,
    timestamp: pino.stdTimeFunctions.isoTime
  });
}

// Baileys بيتكلم كتير جدًا على الـ debug، بنسكته ونطلع احنا اللي محتاجينه بس.
export const silentBaileysLogger = pino({ level: 'silent' });
