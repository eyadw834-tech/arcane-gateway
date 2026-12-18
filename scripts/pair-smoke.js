/**
 * تجربة حية: بنطلب كود ربط حقيقي من واتساب لرقم تجريبي، بنتأكد إن السلسلة كلها شغالة
 * (سوكيت Baileys -> سيرفر واتساب -> كود راجع)، وبعدين بنقفل الجلسة ونمسحها.
 *
 * الاستخدام: node scripts/pair-smoke.js 201000000000
 * الرقم لازم يكون تجريبي/بتاعك انت. السكربت مش بيحفظ أي حاجة بعد ما يخلص.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { SessionManager, STATUS } from '../src/session-manager.js';
import { config } from '../src/config.js';

const number = process.argv[2];
if (!number) {
  console.error('استخدم: node scripts/pair-smoke.js <countrycode+number>');
  process.exit(1);
}

const sessionsDir = path.resolve('./.smoke-sessions');
await fs.rm(sessionsDir, { recursive: true, force: true });

const manager = new SessionManager({
  ...config,
  maxSessions: 1,
  sessionsDir,
  restoreSessions: false,
  pairingTimeoutMs: 120000
});
await manager.init();

const started = Date.now();
let exitCode = 0;

try {
  const { record } = await manager.requestPairing(number, { surface: 'smoke' });
  const snapshot = manager.snapshotFor(record, { includeCode: true });
  const maskedCode = snapshot.code ? `${snapshot.code.slice(0, 2)}••••${snapshot.code.slice(-2)}` : null;

  console.log('--- نتيجة التجربة ---');
  console.log('الرقم:', snapshot.number);
  console.log('الحالة:', snapshot.status);
  console.log('الكود وصل من واتساب:', Boolean(snapshot.code), maskedCode ? `(${maskedCode})` : '');
  console.log('طول الكود:', snapshot.code ? snapshot.code.length : 0);
  console.log('صلاحية الكود لحد:', snapshot.codeExpiresAt ? new Date(snapshot.codeExpiresAt).toISOString() : '-');
  console.log('الوقت اللي أخده الطلب:', `${Date.now() - started} ms`);
  console.log('الجلسات الحية:', JSON.stringify(manager.stats()));

  if (snapshot.status !== STATUS.waiting || !snapshot.code) {
    console.error('فشل: مفيش كود رجع من واتساب');
    exitCode = 1;
  }
} catch (err) {
  console.error('فشل طلب الكود:', err.code || '', err.message);
  exitCode = 1;
} finally {
  await manager.shutdown();
  await fs.rm(sessionsDir, { recursive: true, force: true });
  console.log('اتنضف كل حاجة. خروج:', exitCode);
  process.exit(exitCode);
}
