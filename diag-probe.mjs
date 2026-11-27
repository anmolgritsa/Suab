/** throwaway diagnostic: login → open attendance → dump everything relevant */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preview } from 'vite';

const previewServer = await preview({ root: process.cwd(), preview: { port: 4175, strictPort: true } });
console.log('preview up');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const dir = tmpdir() + '\\supat-diag-' + Date.now();
const proc = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9228', `--user-data-dir=${dir}`,
  '--no-first-run', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);
execSync('curl -s http://127.0.0.1:9228/json/version >NUL', { shell: true });

const list = await (await fetch('http://127.0.0.1:9228/json')).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
const consoleLogs = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.consoleAPICalled') {
    consoleLogs.push(msg.params.type + ': ' + (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleLogs.push('EXCEPTION: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || '?'));
  }
  if (msg.method === 'Log.entryAdded') {
    consoleLogs.push('LOG[' + msg.params.entry.level + ']: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  }
};
await new Promise((res) => ws.addEventListener('open', res));

const id = () => ++nextId;
async function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = id();
    pending.set(msgId, (msg) => {
      if (msg.error) reject(new Error(method + ': ' + msg.error.message));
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
async function waitFor(expression, timeoutMs = 25000) {
  const start = Date.now();
  for (;;) {
    const value = await evaluate(expression);
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout');
    await sleep(300);
  }
}

try {
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Log.enable');
  await call('Network.enable');
  await call('Page.navigate', { url: 'http://localhost:4175' });
  await sleep(1500);
  await waitFor(`(async () => document.querySelectorAll('input').length >= 2)()`);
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
  await waitFor(`(async () => document.body.innerText.includes('Supervisor'))()`);
  console.log('logged in');

  const labelFound = await evaluate(`(async () => {
    const label = [...document.querySelectorAll('.action-card__label')]
      .find((el) => el.textContent.trim() === 'Attendance');
    if (!label) return 'NO ATTENDANCE LABEL; body: ' + document.body.innerText.slice(0, 300);
    label.closest('button').click();
    return 'clicked';
  })()`);
  console.log('attendance card:', labelFound);

  await sleep(5000); // give the fetch plenty of time

  const dump = await evaluate(`(async () => {
    const supat = document.querySelector('.supat');
    return JSON.stringify({
      hasSupat: !!supat,
      supatHtml: supat ? supat.outerHTML.slice(0, 2500) : null,
      resources: performance.getEntriesByType('resource').map((e) => e.initiatorType + ' ' + e.name.slice(0, 110)),
      auth: localStorage.getItem('suab.supabaseAuth')?.slice(0, 220) || null,
      keys: Object.keys(localStorage),
    });
  })()`);
  console.log('\n=== DUMP ===\n' + dump);
  console.log('\n=== CONSOLE ===');
  for (const line of consoleLogs.slice(0, 25)) console.log(line);
} catch (error) {
  console.log('PROBE ERROR:', error.message);
  if (consoleLogs.length) {
    console.log('\n=== CONSOLE (at error) ===');
    for (const line of consoleLogs.slice(0, 25)) console.log(line);
  }
}
proc.kill();
previewServer.httpServer.close();
process.exit(0);
