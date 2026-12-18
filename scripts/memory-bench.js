/**
 * قياس الرام الحقيقي لكل جلسة: بيفتح N جلسات حقيقية (طلب كود ربط من واتساب)
 * وبيقيس فرق الذاكرة قبل وبعد.
 *
 * الاستخدام: node scripts/memory-bench.js 3 201000000001 201000000002 201000000003
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { SessionManager } from '../src/session-manager.js';
import { config } from '../src/config.js';

const count = Number.parseInt(process.argv[2] || '3', 10);
const numbers = process.argv.slice(3, 3 + count);
if (numbers.length !== count) {
  console.error('استخدم: node scripts/memory-bench.js <count> <number1> <number2> ...');
  process.exit(1);
}

const sessionsDir = path.resolve('./.bench-sessions');
await fs.rm(sessionsDir, { recursive: true, force: true });

const mb = (bytes) => Math.round((bytes / 1024 / 1024) * 10) / 10;
const gc = () => {
  if (typeof global.gc === 'function') {
    global.gc();
    global.gc();
  }
};
const snapshot = () => {
  gc();
  const m = process.memoryUsage();
  return { rss: m.rss, heap: m.heapUsed + m.external + m.arrayBuffers };
};
const rss = () => snapshot().rss;

const manager = new SessionManager({
  ...config,
  maxSessions: count,
  sessionsDir,
  restoreSessions: false,
  pairingTimeoutMs: 300000
});
await manager.init();

gc();
await new Promise((r) => setTimeout(r, 1000));
const base = snapshot();
const baseline = base.rss;
console.log(`baseline RSS (node + deps محمّلة): ${mb(base.rss)} MB — heap+external: ${mb(base.heap)} MB`);

const samples = [];
for (const number of numbers) {
  try {
    await manager.requestPairing(number, { surface: 'bench' });
    // نسيب السوكيت يفتح ويتنفس شوية
    await new Promise((r) => setTimeout(r, 8000));
    const after = snapshot();
    samples.push({ number, ...after });
    console.log(
      `${number}: RSS = ${mb(after.rss)} MB (+${mb(after.rss - baseline)} MB) — heap+external = ${mb(after.heap)} MB (+${mb(after.heap - base.heap)} MB)`
    );
  } catch (err) {
    console.log(`${number}: فشل (${err.code || err.message})`);
  }
}

const finalSnap = snapshot();
const finalRss = finalSnap.rss;
const live = manager.stats().live;
const perSession = live > 0 ? (finalSnap.heap - base.heap) / live : 0;
const perSessionRss = live > 0 ? (finalRss - baseline) / live : 0;

console.log('---');
console.log(`جلسات حية: ${live}`);
console.log(`RSS النهائي: ${mb(finalRss)} MB`);
console.log(`متوسط الزيادة لكل جلسة (heap+external): ${mb(perSession)} MB`);
console.log(`متوسط الزيادة لكل جلسة (RSS): ${mb(perSessionRss)} MB`);
console.log(`تقدير 40 جلسة (heap+external): ${mb(base.heap + perSession * 40)} MB`);
console.log(`تقدير 40 جلسة (RSS): ${mb(baseline + perSessionRss * 40)} MB`);

await manager.shutdown();
await fs.rm(sessionsDir, { recursive: true, force: true });
process.exit(0);
