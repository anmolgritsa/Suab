/** probe-alerts-tab.mjs — reproduce the USER's actual path in a real browser:
 *  dev server → login as the supervisor → tap the bottom-nav "Alerts" tab
 *  (the entry every user would use) → dump exactly what renders, every
 *  console error, and whether GET /supervisor/emergency-alerts is fired at
 *  all from that screen. Also fetches the API from inside the page with the
 *  session's own token to capture the REAL response shape. */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';

const PORT = Number(process.env.PROBE_PORT ?? 4179);
const BASE = `http://localhost:${PORT}/Suab-deploy/`;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const server = await createServer({
  root: process.cwd(),
  server: { port: PORT, strictPort: true },
  logLevel: 'error',
});
await server.listen();
console.log('DEV server up at', BASE);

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
const apiCalls = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.consoleAPICalled') {
    consoleLogs.push(msg.params.type + ': ' + (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || '?');
  }
  if (msg.method === 'Network.responseReceived') {
    const url = msg.params.response.url;
    if (url.includes('supabase')) {
      apiCalls.push(msg.params.response.status + ' ' + url.replace(/https:\/\/[^/]+/, ''));
    }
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

  /* ### section-alerts-tab */
  // THE USER'S PATH: tap the bottom-nav "Alerts" tab.
  await evaluate(`(async () => {
    const tab = [...document.querySelectorAll('.sup__nav-item')]
      .find((b) => b.textContent.trim().toLowerCase().includes('alerts'));
    if (!tab) throw new Error('Alerts tab not found');
    tab.click();
    return 'clicked Alerts tab';
  })()`);
  await waitFor(`!!document.querySelector('.screen__title')`, 15000, 'alerts screen');
  await sleep(2500); // let any fetch settle

  const dump = await evaluate(`(async () => {
    const cards = [...document.querySelectorAll('.supal__card')];
    return JSON.stringify({
      title: document.querySelector('.screen__title')?.textContent ?? null,
      subtitle: document.querySelector('.screen__subtitle')?.textContent ?? null,
      cardCount: cards.length,
      emptyText: document.querySelector('.supal__empty')?.textContent ?? null,
      stateText: document.querySelector('.supal__state-text')?.textContent ?? null,
      bodyText: document.querySelector('.supal__body')?.innerText?.slice(0, 500) ?? 'NO BODY',
      supabaseCalls: performance.getEntriesByType('resource')
        .filter((e) => e.name.includes('supabase'))
        .map((e) => e.name.slice(0, 130)),
    });
  })()`);
  console.log('\n=== ALERTS TAB DUMP ===\n' + dump);

  /* ### section-api-shape */
  // The REAL response shape, fetched from inside the page with the session's
  // own token (the same one fetchEmergencyAlerts would send).
  const shape = await evaluate(`(async () => {
    const auth = JSON.parse(localStorage.getItem('suab.supabaseAuth') ?? 'null');
    if (!auth?.accessToken) return JSON.stringify({ error: 'no saved session' });
    const res = await fetch('https://ooyidpdgnelhxpoxjlkv.supabase.co/functions/v1/supervisor/emergency-alerts', {
      headers: { Authorization: 'Bearer ' + auth.accessToken, apikey: 'sb_publishable_LctxwnEmQ7TmpY-aaNkyug_FvtJxtyo' },
    });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = text.slice(0, 200); }
    return JSON.stringify({
      status: res.status,
      topLevelType: Array.isArray(body) ? 'array' : typeof body,
      topLevelKeys: body && typeof body === 'object' ? Object.keys(body) : null,
      dataIsArray: Array.isArray(body?.data),
      dataLength: Array.isArray(body?.data) ? body.data.length : null,
      firstRecord: Array.isArray(body?.data) && body.data[0] ? body.data[0] : null,
    });
  })()`);
  console.log('\n=== API SHAPE (from the page, session token) ===\n' + shape);
} catch (error) {
  console.log('PROBE ERROR:', error.message);
  try {
    console.log('body at error:', await evaluate(`document.body.innerText.slice(0, 400)`));
  } catch { /* page gone */ }
}

/* ### section-report */
console.log('\n=== API CALLS OBSERVED (' + apiCalls.length + ') ===');
for (const line of apiCalls.slice(0, 12)) console.log(line);
console.log('\n=== EXCEPTIONS (' + exceptions.length + ') ===');
for (const line of exceptions.slice(0, 10)) console.log(line);
console.log('\n=== CONSOLE (' + consoleLogs.length + ') ===');
for (const line of consoleLogs.slice(0, 20)) console.log(line);
chrome.kill();
server.httpServer.close();
process.exit(0);
