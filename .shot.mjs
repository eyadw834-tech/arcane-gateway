import puppeteer from 'puppeteer-core';

const base = 'http://localhost:3111';
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none']
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const snap = async (page, name, fullPage = false) => {
  const path = `/downloads/shots/${name}.png`;
  await page.screenshot({ path, fullPage });
  return path;
};
const out = [];

const desk = await browser.newPage();
await desk.setViewport({ width: 1440, height: 900 });
await desk.goto(base, { waitUntil: 'networkidle2' });
await wait(1800);
out.push(await snap(desk, 'v3-home-desktop'));

await desk.type('#number', '201000000901');
await desk.click('#submit-btn');
await desk.waitForFunction(() => document.getElementById('code')?.textContent.trim() !== '----', { timeout: 40000 });
await wait(1200);
out.push(await snap(desk, 'v3-code-desktop', true));
const creds = await desk.evaluate(() => JSON.parse(sessionStorage.getItem('arcane.creds') || 'null'));
console.log('creds', creds ? 'ok' : 'missing');

const manage = await browser.newPage();
await manage.setViewport({ width: 1200, height: 1000 });
await manage.goto(base + '/manage', { waitUntil: 'networkidle2' });
if (creds) {
  await manage.evaluate((c) => {
    localStorage.setItem('arcane.sid', c.sessionId);
    localStorage.setItem('arcane.secret', c.secret);
  }, creds);
  await manage.reload({ waitUntil: 'networkidle2' });
  await wait(1800);
  out.push(await snap(manage, 'v3-manage', true));
}

const admin = await browser.newPage();
await admin.setViewport({ width: 1440, height: 1000 });
await admin.goto(base + '/admin', { waitUntil: 'networkidle2' });
await admin.type('#token', 'test-admin-123');
await admin.click('#login-btn');
await admin.waitForFunction(() => !document.getElementById('panel').hidden, { timeout: 15000 });
await wait(1500);
out.push(await snap(admin, 'v3-admin', true));

const mob = await browser.newPage();
await mob.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
await mob.goto(base, { waitUntil: 'networkidle2' });
await wait(1400);
out.push(await snap(mob, 'v3-home-mobile'));
await mob.type('#number', '201000000902');
await mob.click('#submit-btn');
await mob.waitForFunction(() => document.getElementById('code')?.textContent.trim() !== '----', { timeout: 40000 });
await wait(1000);
out.push(await snap(mob, 'v3-code-mobile', true));

await browser.close();
console.log(out.join('\n'));
