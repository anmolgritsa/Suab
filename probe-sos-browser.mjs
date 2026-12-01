/** probe-sos-browser.mjs — REAL-browser end-to-end probe of the supervisor
 *  SOS screen: build → preview → seed a today-SOS → login → dashboard →
 *  tap the blinking overlay → SOS screen → dump what actually rendered,
 *  every console error/exception and the network calls. */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { preview } from 'vite';

const PORT = Number(process.env.PROBE_PORT ?? 4179);
const MODE = process.env.PROBE_MODE ?? 'preview'; // 'preview' (built dist) | 'dev'
const BASE = `http://localhost:${PORT}/Suab-deploy/`;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

/* ### section-preview */
let server;
if (MODE === 'dev') {
  const { createServer } = await import('vite');
  server = await createServer({
    root: process.cwd(),
    server: { port: PORT, strictPort: true },
    logLevel: 'error',
  });
  await server.listen();
  console.log('DEV server up at', BASE);
} else {
  server = await preview({
    root: process.cwd(),
    preview: { port: PORT, strictPort: true },
  });
  console.log('PREVIEW (built dist) up at', BASE);
}

/* ### section-seed */
// NOTE: data/syncBridge.js has SYNC_ENABLED = false (demo phase) — the
// browser never pulls the shared db, so seeding via the sync API cannot
// reach it. The SOS record is injected into the BROWSER's localStorage
// instead, right after the dashboard mounts (### section-flow).
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const stamp = new Date().toISOString();
/* ### section-browser */
const dir = `${tmpdir()}\\supab-probe-${Date.now()}`;
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9229', `--user-data-dir=${dir}`,
  '--no-first-run', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);

const list = await (await fetch('http://127.0.0.1:9229/json')).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
const consoleLogs = [];
const exceptions = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.consoleAPICalled') {
    consoleLogs.push(msg.params.type + ': ' + (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || '?');
  }
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    consoleLogs.push('LOG[error]: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  }
};
await new Promise((res) => ws.addEventListener('open', res));

const id = () => ++nextId;
async function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = id();
    pending.set(msgId, (msg) => {
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
      else resolve(msg.result);
    });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error('threw: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text));
  }
  return result.result.value;
}
async function waitFor(expression, timeoutMs = 25000, label = '') {
  const start = Date.now();
  for (;;) {
    let value = false;
    try { value = await evaluate(expression); } catch { /* page mid-transition */ }
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`waitFor timeout: ${label}`);
    await sleep(250);
  }
}
/* ### section-flow */
try {
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Log.enable');
  await call('Network.enable');
  await call('Page.navigate', { url: BASE });
  await waitFor(`document.querySelectorAll('input').length >= 2`, 20000, 'login form');
  await evaluate(`(async () => {
    const inputs = [...document.querySelectorAll('input')];
    const set = (el, v) => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set(inputs[0], '9812345678');
    set(inputs[1], 'SUP001');
    [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Login')).click();
  })()`);
  await waitFor(`document.body.innerText.includes('Supervisor')`, 25000, 'dashboard');
  console.log('logged in, dashboard visible');

  // SCENARIO=error: corrupt the saved Supabase session AFTER login so the
  // SOS screen's fetch goes out with a garbage token → 401 → refresh fails
  // → the screen must show the error state + retry (never a stuck spinner).
  if (process.env.PROBE_SCENARIO === 'error') {
    await evaluate(`(async () => {
      localStorage.setItem('suab.supabaseAuth', JSON.stringify({
        accessToken: 'garbage-token', refreshToken: 'garbage-refresh',
        expiresAt: null, user: { id: 'x', phone: '+919812345678' },
      }));
      return 'auth corrupted';
    })()`);
    console.log('Supabase session corrupted for the error-path scenario');
  }

  // Inject a today-SOS into the browser's OWN localStorage (the sync bridge
  // is disabled, so this is exactly how a labour-side SOS would arrive) and
  // dispatch the same event useStorageSync listens for. The dashboard's
  // alarm hook then trips and the blinking overlay appears.
  await evaluate(`(async () => {
    const KEY = 'suab.db';
    let db = null;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch {}
    if (!db || typeof db !== 'object') db = { version: 3, collections: {} };
    db.collections = db.collections ?? {};
    db.collections.sosAlerts = Array.isArray(db.collections.sosAlerts)
      ? db.collections.sosAlerts : [];
    db.collections.sosAlerts.push({
      id: 'sos-probe-' + Date.now().toString(36),
      labourId: 'LAB001', labourName: 'Ramesh Kumar', machineNumber: 'M-07',
      message: null, date: '${today}', time: '', reportedAt: '${stamp}',
      status: 'new',
      home: { shownDate: '${today}', replaced: false, removed: false, removedAt: null },
      createdAt: '${stamp}', updatedAt: '${stamp}',
    });
    localStorage.setItem(KEY, JSON.stringify(db));
    window.dispatchEvent(new CustomEvent('suab:db-sync', { detail: { key: KEY } }));
    return 'injected';
  })()`);
  console.log('SOS record injected into localStorage');

  // The blinking SOS overlay lasts 4s — poll fast and click it at once.
  await waitFor(`!!document.querySelector('.sos-overlay')`, 15000, 'SOS overlay');
  console.log('SOS overlay visible — tapping it');
  await evaluate(`document.querySelector('.sos-overlay').click()`);

  // The SOS screen mounts and fetches — wait for a REAL terminal state:
  // cards, the empty message, or an error text (loading never counts).
  await waitFor(
    `(() => {
      if (document.querySelector('.supal__card, .supal__empty')) return true;
      const t = document.querySelector('.supal__state-text')?.textContent ?? '';
      return t.length > 0 && !t.includes('Loading');
    })()`,
    45000,
    'SOS screen terminal state',
  );
  await sleep(3000); // settle; snapshot after

  const dump = await evaluate(`(async () => {
    const cards = [...document.querySelectorAll('.supal__card')];
    const body = document.querySelector('.supal__body');
    return JSON.stringify({
      url: location.href,
      title: document.querySelector('.screen__title')?.textContent ?? null,
      cardCount: cards.length,
      firstCardText: cards[0]?.innerText ?? null,
      bodyText: document.body.innerText.slice(0, 600),
      bodyHtmlHead: body ? body.innerHTML.slice(0, 1500) : 'NO .supal__body',
      supabaseCalls: performance.getEntriesByType('resource')
        .filter((e) => e.name.includes('supabase'))
        .map((e) => Math.round(e.duration) + 'ms ' + e.name.slice(0, 130)),
      auth: !!localStorage.getItem('suab.supabaseAuth'),
    });
  })()`);
  console.log('\n=== DUMP ===\n' + dump);
} catch (error) {
  console.log('PROBE ERROR:', error.message);
  try {
    console.log('body at error:', await evaluate(`document.body.innerText.slice(0, 400)`));
  } catch { /* page gone */ }
}

/* ### section-report */
console.log('\n=== EXCEPTIONS (' + exceptions.length + ') ===');
for (const line of exceptions.slice(0, 10)) console.log(line);
console.log('\n=== CONSOLE (' + consoleLogs.length + ') ===');
for (const line of consoleLogs.slice(0, 20)) console.log(line);
chrome.kill();
server.httpServer.close();
process.exit(0);
