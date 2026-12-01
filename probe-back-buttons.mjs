/** probe-back-buttons.mjs — REAL-browser probe of the shared back button.
 *  Mounts the six screens touched by the back-button work (Machine
 *  Allotment, Product Submission, Product Dimensions, and the three
 *  report screens Input Errors / Machine Defect / Output Errors) in
 *  headless Chrome via Vite's dev module graph, verifies each renders
 *  the shared .back-button chip with the right label, CLICKS it, and
 *  proves the onBack callback fired (exactly once per click). Run with:
 *  node probe-back-buttons.mjs */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';

const PORT = Number(process.env.PROBE_PORT ?? 4184);
const BASE = `http://localhost:${PORT}/`;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const server = await createServer({
  root: process.cwd(),
  server: { port: PORT, strictPort: true },
  logLevel: 'error',
});
await server.listen();
console.log('DEV server up at', BASE);

const dir = `${tmpdir()}\\supab-probe-back-${Date.now()}`;
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9235', `--user-data-dir=${dir}`,
  '--no-first-run', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);

const list = await (await fetch('http://127.0.0.1:9235/json')).json();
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

/* ### section-probe */
try {
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: 1, mobile: true });
  await call('Page.navigate', { url: BASE });
  await sleep(2500);

  // The in-page script imports the REAL screens through Vite's dev module
  // graph, mounts each in a real .app-frame shell, verifies the shared
  // back chip and CLICKS it — the onBack spy must fire.
  const IN_PAGE = `(async () => {
    const BASES = ['', '/Suab-deploy'];
    async function pick(path) {
      for (const b of BASES) { const res = await fetch(b + path); if (res.ok) return b + path; }
      return null;
    }
    const i18nUrl = await pick('/src/i18n.jsx');
    const mainUrl = await pick('/src/main.jsx');
    const allotUrl = await pick('/src/screens/MachineAllotmentScreen.jsx');
    const submitUrl = await pick('/src/screens/ProductSubmissionScreen.jsx');
    const pdUrl = await pick('/src/screens/ProductDimensionsScreen.jsx');
    const inputErrUrl = await pick('/src/screens/InputErrorScreen.jsx');
    const machDefUrl = await pick('/src/screens/MachineDefectScreen.jsx');
    const outErrUrl = await pick('/src/screens/OutputErrorScreen.jsx');
    if (!i18nUrl || !mainUrl || !allotUrl || !submitUrl || !pdUrl || !inputErrUrl || !machDefUrl || !outErrUrl) {
      return JSON.stringify({ fatal: 'app module urls not found' });
    }
    const i18nSrc = await (await fetch(i18nUrl)).text();
    const mainSrc = await (await fetch(mainUrl)).text();
    const reactUrl = i18nSrc.match(/"([^"]*deps\\/react\\.js[^"]*)"/)?.[1];
    const domUrl = mainSrc.match(/"([^"]*deps\\/react-dom_client\\.js[^"]*)"/)?.[1];
    if (!reactUrl || !domUrl) return JSON.stringify({ fatal: 'react dep urls not found' });
    const reactMod = await import(reactUrl);
    const React = reactMod.createElement ? reactMod : reactMod.default;
    const domMod = await import(domUrl);
    const createRoot = domMod.createRoot ?? domMod.default?.createRoot;
    if (!React?.createElement || !createRoot) return JSON.stringify({ fatal: 'react apis not resolvable' });
    const { I18nProvider } = await import(i18nUrl);
    const allotMod = await import(allotUrl);
    const submitMod = await import(submitUrl);
    const pdMod = await import(pdUrl);
    const inputErrMod = await import(inputErrUrl);
    const machDefMod = await import(machDefUrl);
    const outErrMod = await import(outErrUrl);

    const host = document.createElement('div');
    host.className = 'app-frame';
    document.body.appendChild(host);
    let currentRoot = null;
    function mount(Screen, props) {
      if (currentRoot) currentRoot.unmount();
      host.innerHTML = '';
      currentRoot = createRoot(host);
      currentRoot.render(React.createElement(I18nProvider, null, React.createElement(Screen, props)));
    }
    const results = [];
    const check = (name, cond, detail = '') =>
      results.push((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  [' + detail + ']'));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    // Shared probe: mount, verify the chip, click it twice (spy must hit 2).
    async function probeScreen(name, Screen, props, expectedLabel, extraClass) {
      let clicks = 0;
      mount(Screen, Object.assign({}, props, { onBack: () => { clicks += 1; } }));
      await wait(350);
      const chip = host.querySelector('button.back-button');
      check(name + ': shared back chip rendered', !!chip);
      if (!chip) return;
      check(name + ': has the ' + extraClass + ' placement class', chip.classList.contains(extraClass), chip.className);
      check(name + ': label is "' + expectedLabel + '"', chip.innerText.trim() === expectedLabel, chip.innerText);
      check(name + ': chip visible and small', chip.offsetWidth > 0 && chip.offsetHeight <= 48,
        chip.offsetWidth + 'x' + chip.offsetHeight);
      chip.click();
      await wait(60);
      check(name + ': click fires onBack', clicks === 1, 'clicks=' + clicks);
      chip.click();
      await wait(60);
      check(name + ': second click still works', clicks === 2, 'clicks=' + clicks);
    }

    const ALLOT = { status: 'ready', data: { work_assignment_id: 'demo-id',
      machine_number: 'MC-07', product_type: 'Stainless Steel Coils', quantity_target: 500 } };
    await probeScreen('MachineAllotment', allotMod.default, {
      assignment: ALLOT, onRetryAssignment: () => {}, onConfirm: () => {}, onOpenScreen: () => {},
    }, 'Back to Check-in', 'home__back');

    await probeScreen('ProductSubmission', submitMod.default, {
      onStartNewShift: () => {}, onLogout: () => {},
    }, 'Back to Home', 'home__back');

    // The three report screens get their chip from the shared ReportShell
    // (same .home shell as the supervisor screens), so the pill shows in
    // BOTH ReportForm states — the probe mounts the form state.
    await probeScreen('InputError', inputErrMod.default, {}, 'Back to Home', 'home__back');
    await probeScreen('MachineDefect', machDefMod.default, {}, 'Back to Home', 'home__back');
    await probeScreen('OutputError', outErrMod.default, {}, 'Back to Home', 'home__back');

    // Product Dimensions — the chip replaced the old bare chevron (.pd-back);
    // it is icon-only, so the label lives in aria-label.
    let pdClicks = 0;
    mount(pdMod.default, {
      assignment: { finished_products: [{ product_name: 'Stainless Steel Pipe', grade: '304', dimensions: [
        { dimension_name: 'length', dimension_value: 6000, unit: 'mm' },
        { dimension_name: 'diameter', dimension_value: 50, unit: 'mm' },
        { dimension_name: 'thickness', dimension_value: 3, unit: 'mm' },
      ] }] },
      onBack: () => { pdClicks += 1; },
    });
    await wait(400);
    const pdChip = host.querySelector('button.back-button.detail__back');
    check('ProductDimensions: shared chip with detail__back', !!pdChip);
    check('ProductDimensions: old bare chevron gone', !host.querySelector('.pd-back'));
    if (pdChip) {
      check('ProductDimensions: aria-label is Back to Machine Allotment',
        pdChip.getAttribute('aria-label') === 'Back to Machine Allotment', pdChip.getAttribute('aria-label'));
      pdChip.click();
      await wait(60);
      check('ProductDimensions: click fires onBack', pdClicks === 1, 'clicks=' + pdClicks);
    }

    return JSON.stringify({ results });
  })()`;

  const out = await evaluate(IN_PAGE);
  const parsed = JSON.parse(out);
  if (parsed.fatal) {
    console.error('FATAL:', parsed.fatal);
    chrome.kill();
    await server.close();
    process.exit(1);
  }
  for (const line of parsed.results) console.log(line);
  const failed = parsed.results.filter((r) => r.startsWith('FAIL')).length;
  console.log('=== EXCEPTIONS (' + exceptions.length + ') ===', JSON.stringify(exceptions));
  console.log(failed === 0 && exceptions.length === 0
    ? 'PROBE PASSED (' + parsed.results.length + ' checks)'
    : 'PROBE FAILED (' + failed + ' failed, ' + exceptions.length + ' exceptions)');
  chrome.kill();
  await server.close();
  process.exit(failed === 0 && exceptions.length === 0 ? 0 : 1);
} catch (error) {
  console.error('PROBE ERROR:', error?.message || error);
  console.error('EXCEPTIONS:', JSON.stringify(exceptions));
  chrome.kill();
  await server.close();
  process.exit(1);
}
/* ### endsection */
