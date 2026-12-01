/** probe-assignment-status.mjs — REAL-browser probe of the assignment
 *  accept flow: the Machine Allotment screen's Next must PATCH
 *  /assignments/status exactly once per assignment (double-click safe),
 *  disable while in flight, show an error note + retry on failure, and
 *  only then confirm (navigate). The REAL screen + REAL
 *  updateAssignmentStatus client run inside Chrome (Vite dev module
 *  graph); window.fetch is stubbed to capture the PATCHes. */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';

const PORT = Number(process.env.PROBE_PORT ?? 4181);
const BASE = `http://localhost:${PORT}/`;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const server = await createServer({
  root: process.cwd(),
  server: { port: PORT, strictPort: true },
  logLevel: 'error',
});
await server.listen();
console.log('DEV server up at', BASE);

const dir = `${tmpdir()}\\supab-probe-${Date.now()}`;
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9231', `--user-data-dir=${dir}`,
  '--no-first-run', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);

const list = await (await fetch('http://127.0.0.1:9231/json')).json();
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

/* ### section-flow */
try {
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Page.navigate', { url: BASE });
  await sleep(2500); // let the app boot once (login screen is fine)

  // The in-page test script: stubs fetch, imports the REAL screen + REAL
  // client through Vite's dev module graph, mounts and clicks.
  const IN_PAGE = `(async () => {
    // 0) A valid unexpired session so the real client sends THIS token.
    localStorage.setItem('suab.supabaseAuth', JSON.stringify({
      accessToken: 'tok-probe-1', refreshToken: 'rt-probe',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'x', phone: '+919812345678' },
    }));

    // 1) Capture every PATCH to /assignments/status; the scenario's
    //    responder decides success/failure/delay.
    const originalFetch = window.fetch.bind(window);
    window.__probe = { patches: [], confirmed: 0, responder: null };
    window.fetch = async (url, options = {}) => {
      const u = String(url);
      if (u.includes('/assignments/status')) {
        window.__probe.patches.push({
          method: options.method,
          url: u,
          auth: options.headers?.Authorization,
          ct: options.headers?.['Content-Type'],
          body: options.body,
        });
        const respond = window.__probe.responder;
        if (!respond) return { ok: false, status: 500, json: async () => null };
        return respond();
      }
      return originalFetch(url, options);
    };

    // 2) Import the REAL modules (react URL read out of the transformed
    //    screen source so the page uses the app's own React copy).
    const screenSrc = await (await fetch('/src/screens/MachineAllotmentScreen.jsx')).text();
    const reactUrl = screenSrc.match(/from\\s*"(\\/node_modules\\/\\.vite\\/deps\\/react\\.js[^"]*)"/)?.[1];
    if (!reactUrl) return JSON.stringify({ fatal: 'react dep url not found' });
    const React = await import(reactUrl);
    const entryCandidates = ['/src/main.jsx', '/src/index.jsx', '/src/main.tsx'];
    let domUrl = null;
    for (const candidate of entryCandidates) {
      const res = await fetch(candidate);
      if (!res.ok) continue;
      domUrl = (await res.text()).match(/from\\s*"(\\/node_modules\\/\\.vite\\/deps\\/react-dom_client\\.js[^"]*)"/)?.[1];
      if (domUrl) break;
    }
    if (!domUrl) return JSON.stringify({ fatal: 'react-dom/client dep url not found' });
    const { createRoot } = await import(domUrl);
    const { I18nProvider } = await import('/src/i18n.jsx');
    const { default: Screen } = await import('/src/screens/MachineAllotmentScreen.jsx');

    // 3) Mount helper — a FRESH root per scenario so the screen's refs
    //    (the single-fire guard) start clean.
    const host = document.createElement('div');
    host.id = 'probe-host';
    document.body.appendChild(host);
    let currentRoot = null;
    function mount(data) {
      if (currentRoot) currentRoot.unmount();
      host.innerHTML = '';
      window.__probe.patches = [];
      window.__probe.confirmed = 0;
      window.__probe.responder = null;
      currentRoot = createRoot(host);
      currentRoot.render(React.createElement(
        I18nProvider,
        null,
        React.createElement(Screen, {
          assignment: { status: 'ready', data },
          onRetryAssignment: () => {},
          onOpenScreen: () => {},
          onConfirm: () => { window.__probe.confirmed += 1; },
        }),
      ));
    }
    const $ = () => host.querySelector('.allot__actions .btn-primary');
    const ok200 = (body) => () => new Promise((r) => setTimeout(() => r({ ok: true, status: 200, json: async () => ({ data: body ?? null }) }), 250));
    const fail500 = () => () => new Promise((r) => setTimeout(() => r({ ok: false, status: 500, json: async () => null }), 120));
    const results = [];
    const check = (name, cond, detail = '') => results.push((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  [' + detail + ']'));

    /* ### section-scenarios */
    const SAMPLE = { machine_number: 'M-01', product_type: 'Fasteners', quantity_target: 500 };

    // S1 — render, double-click during flight, wire format, repeat after
    // success (the startedRef guard).
    mount({ id: 'a-100', ...SAMPLE });
    await new Promise((r) => setTimeout(r, 150));
    check('render: cards + Next visible', host.innerText.includes('Machine No.') && host.innerText.includes('M-01') && $() !== null);
    window.__probe.responder = ok200({ id: 'a-100', status: 'in_progress' });
    const btn = $();
    btn.click(); btn.click(); // double-click in the same tick
    await new Promise((r) => setTimeout(r, 80)); // mid-flight
    check('in-flight: button disabled', btn.disabled === true, String(btn.disabled));
    check('in-flight: label swaps to Starting', btn.textContent.includes('Starting'), btn.textContent);
    await new Promise((r) => setTimeout(r, 700)); // settle
    check('double-click: exactly 1 PATCH', window.__probe.patches.length === 1, String(window.__probe.patches.length));
    const p = window.__probe.patches[0] ?? {};
    check('patch: method PATCH', p.method === 'PATCH', String(p.method));
    check('patch: hits /assignments/status', String(p.url ?? '').endsWith('/functions/v1/assignments/status'), String(p.url));
    check('patch: Bearer token from the session', p.auth === 'Bearer tok-probe-1', String(p.auth));
    check('patch: Content-Type json', p.ct === 'application/json', String(p.ct));
    check('patch: body {assignment_id, status}', p.body === JSON.stringify({ assignment_id: 'a-100', status: 'in_progress' }), String(p.body));
    check('success: onConfirm fired once', window.__probe.confirmed === 1, String(window.__probe.confirmed));
    check('success: button re-enabled', btn.disabled === false, String(btn.disabled));
    check('success: no error note', !host.innerText.includes("Couldn't start the assignment"));
    btn.click(); // another click AFTER success
    await new Promise((r) => setTimeout(r, 400));
    check('repeat after success: still 1 PATCH', window.__probe.patches.length === 1, String(window.__probe.patches.length));
    check('repeat after success: onConfirm not re-fired', window.__probe.confirmed === 1, String(window.__probe.confirmed));

    // S2 — triple-click with an instant responder.
    mount({ id: 'a-200', ...SAMPLE });
    await new Promise((r) => setTimeout(r, 150));
    window.__probe.responder = ok200(null);
    const b2 = $();
    b2.click(); b2.click(); b2.click();
    await new Promise((r) => setTimeout(r, 500));
    check('triple-click: exactly 1 PATCH', window.__probe.patches.length === 1, String(window.__probe.patches.length));
    check('triple-click: onConfirm once', window.__probe.confirmed === 1, String(window.__probe.confirmed));

    // S3 — failure shows the error note, stays put, Next retries.
    mount({ id: 'a-300', ...SAMPLE });
    await new Promise((r) => setTimeout(r, 150));
    window.__probe.responder = fail500();
    $().click();
    await new Promise((r) => setTimeout(r, 500));
    check('failure: error note shown', host.innerText.includes("Couldn't start the assignment"));
    check('failure: onConfirm NOT called', window.__probe.confirmed === 0, String(window.__probe.confirmed));
    check('failure: button re-enabled for retry', $().disabled === false, String($().disabled));
    window.__probe.responder = ok200(null);
    $().click();
    await new Promise((r) => setTimeout(r, 700));
    check('retry: second PATCH sent', window.__probe.patches.length === 2, String(window.__probe.patches.length));
    check('retry: onConfirm after success', window.__probe.confirmed === 1, String(window.__probe.confirmed));
    check('retry: error note cleared', !host.innerText.includes("Couldn't start the assignment"));

    // S4 — a record without an id: no PATCH, error note, stays on screen.
    mount({ ...SAMPLE });
    await new Promise((r) => setTimeout(r, 150));
    $().click();
    await new Promise((r) => setTimeout(r, 300));
    check('missing id: zero PATCHes', window.__probe.patches.length === 0, String(window.__probe.patches.length));
    check('missing id: error note shown', host.innerText.includes("Couldn't start the assignment"));
    check('missing id: screen stays usable', host.innerText.includes('Machine No.'));

    return JSON.stringify({ results, patches: window.__probe.patches });
  })()`;
  const outcome = JSON.parse(await evaluate(IN_PAGE));
  if (outcome.fatal) throw new Error(outcome.fatal);
  console.log('\n=== SCENARIO RESULTS ===');
  for (const line of outcome.results) console.log(line);
  console.log('\n=== CAPTURED PATCHES ===');
  console.log(JSON.stringify(outcome.patches, null, 2));
  const failedCount = outcome.results.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\nPROBE ${failedCount === 0 ? 'PASSED' : 'FAILED'} (${outcome.results.filter((r) => r.startsWith('PASS')).length} passed, ${failedCount} failed)`);
} catch (error) {
  console.log('PROBE ERROR:', error.message);
  try { console.log('body at error:', await evaluate(`document.body.innerText.slice(0, 300)`)); } catch { /* page gone */ }
}
/* ### section-report */
console.log('\n=== EXCEPTIONS (' + exceptions.length + ') ===');
for (const line of exceptions.slice(0, 10)) console.log(line);
console.log('\n=== CONSOLE (' + consoleLogs.length + ') ===');
for (const line of consoleLogs.slice(0, 12)) console.log(line);
chrome.kill();
server.httpServer.close();
process.exit(0);
