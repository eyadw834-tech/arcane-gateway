import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { FakeManager, wait } from './helpers.js';

// التايمرات في المدير unref عشان السيرفر يقفل نضيف، فالاختبارات لازم تمسك اللوب
const keepAlive = setInterval(() => {}, 1000);
after(() => clearInterval(keepAlive));

test('طلب رقم غلط بيترفض', async () => {
  const manager = new FakeManager();
  await assert.rejects(() => manager.requestPairing('01012345678'), /مش مظبوط/);
});

test('السقف بيتطبق والطابور بيستنى لحد ما مكان يفضى', async () => {
  const manager = new FakeManager({ maxSessions: 1, queueMax: 2, queueTimeoutMs: 2000 });

  const first = await manager.requestPairing('201111111111', { surface: 'web' });
  assert.equal(first.record.status, 'waiting_for_code');
  assert.equal(manager.stats().live, 1);

  let secondDone = false;
  const secondPromise = manager.requestPairing('201222222222', { surface: 'web' }).then((res) => {
    secondDone = true;
    return res;
  });

  await wait(80);
  assert.equal(secondDone, false, 'الطلب التاني لازم يستنى');
  assert.equal(manager.stats().queued, 1);

  await manager.disconnect('201111111111', { deleteSession: false });
  const second = await secondPromise;
  assert.equal(secondDone, true);
  assert.equal(second.record.number, '201222222222');
  assert.equal(manager.stats().live, 1);
});

test('الطابور لما يتملى بيرفض برسالة مليان', async () => {
  const manager = new FakeManager({ maxSessions: 1, queueMax: 1, queueTimeoutMs: 5000 });
  await manager.requestPairing('201111111111');
  const queued = manager.requestPairing('201222222222');
  await wait(20);
  await assert.rejects(() => manager.requestPairing('201333333333'), (err) => err.code === 'full');
  await manager.disconnect('201111111111', { deleteSession: false });
  await queued;
});

test('الطابور بيموت بالتايم أوت وبيقول مليان', async () => {
  const manager = new FakeManager({ maxSessions: 1, queueMax: 3, queueTimeoutMs: 120 });
  await manager.requestPairing('201111111111');
  await assert.rejects(() => manager.requestPairing('201222222222'), (err) => err.code === 'full');
});

test('نفس الرقم مرتين بيرجع نفس الجلسة ونفس الكود', async () => {
  const manager = new FakeManager({ maxSessions: 3 });
  const a = await manager.requestPairing('201111111111');
  const b = await manager.requestPairing('201111111111');
  assert.equal(b.reused, true);
  assert.equal(a.record.ticket, b.record.ticket);
  assert.equal(manager.stats().live, 1);
});

test('التذكرة بتوصل لجلسة واحدة بس', async () => {
  const manager = new FakeManager({ maxSessions: 3 });
  const a = await manager.requestPairing('201111111111');
  const b = await manager.requestPairing('201222222222');
  assert.notEqual(a.record.ticket, b.record.ticket);
  assert.equal(manager.getByTicket(a.record.ticket).number, '201111111111');
  assert.equal(manager.getByTicket(b.record.ticket).number, '201222222222');
  assert.equal(manager.getByTicket('nope'), null);
});

test('لو الفتح فشل، المكان بيترجع للسقف', async () => {
  const manager = new FakeManager({ maxSessions: 1 });
  manager.failNext = new Error('pairing blew up');
  await assert.rejects(() => manager.requestPairing('201111111111'), /blew up/);
  assert.equal(manager.stats().live, 0);
  const ok = await manager.requestPairing('201222222222');
  assert.equal(ok.record.status, 'waiting_for_code');
});

test('الجلسة المعلقة بتقفل لوحدها وتسيب مكانها', async () => {
  const manager = new FakeManager({ maxSessions: 1, pairingTimeoutMs: 80 });
  const { record } = await manager.requestPairing('201111111111');
  // بنحاكي مؤقت الانتظار اللي بيتظبط بعد الكود
  manager._armPairingTimeout(record);
  await wait(150);
  assert.equal(manager.stats().live, 0);
});

test('الأدمن بيشوف الأرقام كاملة', async () => {
  const manager = new FakeManager({ maxSessions: 3 });
  await manager.requestPairing('201111111111', { surface: 'telegram' });
  const list = manager.adminList();
  assert.equal(list.length, 1);
  assert.equal(list[0].number, '201111111111');
  assert.equal(list[0].surface, 'telegram');
});
