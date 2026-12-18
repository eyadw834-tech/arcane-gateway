const $ = (id) => document.getElementById(id);
const TICKET_KEY = 'arcane.ticket';

const CRED_KEY = 'arcane.creds';
let ticket = sessionStorage.getItem(TICKET_KEY);
let pollTimer = null;
let tickTimer = null;
let codeExpiresAt = null;

const state = { code: null, status: null };

/* ------------------------------------------------------------ أدوات */

function showStep(id) {
  for (const step of ['step-number', 'step-code', 'step-connected', 'step-down']) {
    $(step).hidden = step !== id;
  }
}

function setError(message) {
  const box = $('form-error');
  box.textContent = message || '';
  box.hidden = !message;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...options
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || data.ok === false) {
    const err = new Error(data.message || 'حصل خطأ، جرب تاني');
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

/* --------------------------------------------------------- خلفية متغيرة */

const heroArt = ['/img/hero-1.jpg', '/img/hero-2.jpg', '/img/hero-3.jpg', '/img/hero-4.jpg'];
const panelArt = ['/img/panel-1.jpg', '/img/panel-2.jpg', '/img/panel-3.jpg'];
let heroIndex = 0;

function preload(list) {
  for (const src of list) {
    const img = new Image();
    img.src = src;
  }
}

function rotateHero() {
  heroIndex = (heroIndex + 1) % heroArt.length;
  const art = $('art');
  art.style.opacity = '0';
  setTimeout(() => {
    art.style.backgroundImage = `url("${heroArt[heroIndex]}")`;
    art.style.opacity = '1';
  }, 420);
}

/* -------------------------------------------------------------- العرض */

function renderStatusPill(status) {
  const pill = $('status-pill');
  pill.className = 'status';
  const label = pill.querySelector('span');
  if (status === 'waiting_for_code') {
    label.textContent = 'مستني الكود في واتساب';
  } else if (status === 'starting') {
    label.textContent = 'بنجهز الجلسة';
  } else if (status === 'reconnecting') {
    pill.classList.add('warn');
    label.textContent = 'بيحاول يرجع يتوصل';
  } else if (status === 'expired') {
    pill.classList.add('warn');
    label.textContent = 'الكود انتهى';
  } else {
    pill.classList.add('bad');
    label.textContent = 'محتاج إعادة ربط';
  }
}

function startCountdown() {
  if (tickTimer) clearInterval(tickTimer);
  const tick = () => {
    if (!codeExpiresAt) return;
    const total = Math.max(1, codeExpiresAt - Date.now());
    const seconds = Math.round(total / 1000);
    const bar = $('countdown-bar');
    const text = $('countdown-text');
    bar.style.width = `${Math.max(0, Math.min(100, (total / 120000) * 100))}%`;
    if (seconds <= 0) {
      text.textContent = 'الكود خلص — دوس «كود جديد»';
      return;
    }
    const m = Math.floor(seconds / 60);
    const s = String(seconds % 60).padStart(2, '0');
    text.textContent = `باقي ${m}:${s} على انتهاء الكود`;
  };
  tick();
  tickTimer = setInterval(tick, 1000);
}

function stopTimers() {
  if (pollTimer) clearInterval(pollTimer);
  if (tickTimer) clearInterval(tickTimer);
  pollTimer = null;
  tickTimer = null;
}

function showCredentials(credentials) {
  if (!credentials) return;
  $('cred-id').textContent = credentials.sessionId;
  $('cred-secret').textContent = credentials.secret;
  $('creds-block').hidden = false;
}

function sessionLine(snapshot) {
  if (!snapshot.worker?.label) return '';
  return `الجلسة على <b>${snapshot.worker.label}</b>`;
}

function render(snapshot) {
  state.status = snapshot.status;
  const status = snapshot.status;

  if (status === 'connected') {
    stopTimers();
    $('connected-number').textContent = snapshot.number || '';
    $('connected-worker').innerHTML = sessionLine(snapshot);
    showStep('step-connected');
    return;
  }

  if (['expired', 'failed', 'logged_out', 'replaced', 'worker_down', 'disconnected'].includes(status)) {
    stopTimers();
    const messages = {
      expired: ['الكود خلص', 'محدش كتب الكود في الوقت. اطلب كود جديد وكمّل.'],
      failed: ['حصلت مشكلة', 'واتساب رفض الجلسة. اتأكد إن الرقم صح وإنه عليه واتساب.'],
      logged_out: ['الرقم اتفصل', 'الرقم اتشال من «الأجهزة المرتبطة» في واتساب.'],
      replaced: ['الجلسة اتفتحت من مكان تاني', 'حساب واتساب نفسه اتفتح على جهاز تاني فالجلسة دي اتقفلت.'],
      worker_down: ['السيرفر وقع', 'السيرفر اللي شايل جلستك مش متاح دلوقتي. اربط من جديد وهنحطك على سيرفر شغال.'],
      disconnected: ['الجلسة مقفولة', 'لو عايز ترجع، اربط من جديد في ثانية.']
    };
    const [title, text] = messages[status] || ['محتاج إعادة ربط', 'اربط من جديد وكمّل.'];
    $('down-title').textContent = title;
    $('down-text').textContent = text;
    showStep('step-down');
    return;
  }

  showStep('step-code');
  renderStatusPill(status);

  if (status === 'waiting_for_code' && snapshot.code) {
    $('code').textContent = snapshot.code;
    state.code = snapshot.code;
    codeExpiresAt = snapshot.codeExpiresAt;
    startCountdown();
  } else {
    $('code').textContent = '----';
  }

  $('session-line').innerHTML = sessionLine(snapshot);
  if (snapshot.worker?.label) {
    $('panel').style.backgroundImage = `linear-gradient(rgba(11,12,16,.92), rgba(11,12,16,.96)), url("${
      panelArt[heroIndex % panelArt.length]
    }")`;
    $('panel').style.backgroundSize = 'cover';
    $('panel').style.backgroundPosition = 'center';
  }
}

async function refresh() {
  if (!ticket) return;
  try {
    const data = await api(`/api/session?ticket=${encodeURIComponent(ticket)}`);
    render(data);
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(TICKET_KEY);
      ticket = null;
      stopTimers();
      showStep('step-number');
      setError('الجلسة انتهت، ابدأ من جديد.');
    }
  }
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(refresh, 3000);
}

/* ------------------------------------------------------------ الأحداث */

$('pair-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('');
  const button = $('submit-btn');
  button.disabled = true;
  button.querySelector('span').textContent = 'بنجهز الكود…';
  try {
    const data = await api('/api/pair', {
      method: 'POST',
      body: JSON.stringify({ number: $('number').value })
    });
    ticket = data.ticket;
    sessionStorage.setItem(TICKET_KEY, ticket);
    if (data.credentials) {
      sessionStorage.setItem(CRED_KEY, JSON.stringify(data.credentials));
      showCredentials(data.credentials);
    }
    render(data);
    startPolling();
    updateCapLine();
  } catch (err) {
    setError(err.message);
    if (err.code === 'no_workers' || err.code === 'full') updateCapLine();
  } finally {
    button.disabled = false;
    button.querySelector('span').textContent = 'اطلب كود الربط';
  }
});

$('copy-creds').addEventListener('click', async () => {
  const creds = JSON.parse(sessionStorage.getItem(CRED_KEY) || 'null');
  if (!creds) return;
  try {
    await navigator.clipboard.writeText(`session id: ${creds.sessionId}\nsecret: ${creds.secret}`);
    $('copy-creds').textContent = 'اتنسخ ✓';
    setTimeout(() => ($('copy-creds').textContent = 'نسخ الاتنين'), 1600);
  } catch {
    $('copy-creds').textContent = 'انسخهم بإيدك';
  }
});

$('copy-btn').addEventListener('click', async () => {
  if (!state.code) return;
  try {
    await navigator.clipboard.writeText(state.code);
    $('copy-btn').textContent = 'اتنسخ ✓';
    setTimeout(() => ($('copy-btn').textContent = 'نسخ الكود'), 1600);
  } catch {
    $('copy-btn').textContent = 'انسخه بإيدك';
  }
});

$('refresh-btn').addEventListener('click', async () => {
  if (!ticket) return;
  try {
    const data = await api('/api/session/refresh-code', {
      method: 'POST',
      body: JSON.stringify({ ticket })
    });
    render(data);
  } catch (err) {
    setError(err.message);
  }
});

async function disconnect() {
  if (ticket) {
    await api('/api/session/disconnect', { method: 'POST', body: JSON.stringify({ ticket }) }).catch(() => null);
  }
  sessionStorage.removeItem(TICKET_KEY);
  ticket = null;
  stopTimers();
  showStep('step-number');
  setError('');
  updateCapLine();
}

$('disconnect-btn').addEventListener('click', disconnect);
$('disconnect-btn-2').addEventListener('click', disconnect);
$('retry-btn').addEventListener('click', () => {
  sessionStorage.removeItem(TICKET_KEY);
  ticket = null;
  showStep('step-number');
  updateCapLine();
});

async function updateCapLine() {
  try {
    const stats = await api('/api/stats');
    const line = $('cap-line');
    if (!stats.workers) {
      line.textContent = 'الخدمة بتتجهز دلوقتي';
    } else if (stats.remaining <= 0) {
      line.textContent = 'الخدمة مليانة دلوقتي — جرب بعد شوية';
    } else {
      line.textContent = `فيه مكان لـ ${stats.remaining} جلسة من ${stats.cap}`;
    }
  } catch {
    /* لو الإحصائيات وقعت مش مشكلة */
  }
}

/* --------------------------------------------------------------- بداية */

preload([...heroArt, ...panelArt]);
const storedCreds = sessionStorage.getItem(CRED_KEY);
if (storedCreds) {
  try {
    showCredentials(JSON.parse(storedCreds));
  } catch {
    /* ignore */
  }
}
setInterval(rotateHero, 14000);
updateCapLine();

if (ticket) {
  refresh();
  startPolling();
} else {
  showStep('step-number');
}
