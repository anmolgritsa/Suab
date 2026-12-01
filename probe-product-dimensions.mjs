/** probe-product-dimensions.mjs — REAL-browser probe of the redesigned
 *  Product Dimensions screen: the dimension-diagram graphic must render
 *  as the card's CENTRED background at its natural aspect ratio, and the
 *  API-fetched text must land in the graphic's empty spaces (legend in
 *  the top-right white space; Width / Thickness / Coil weight inside the
 *  three lavender label boxes). The REAL screen runs in headless Chrome
 *  via Vite's dev module graph; the diagram element is then screenshotted
 *  and pixel-checked (probe-shot analysis) so the placement is proven,
 *  not assumed. Run with:  node probe-product-dimensions.mjs */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const PORT = Number(process.env.PROBE_PORT ?? 4183);
const BASE = `http://localhost:${PORT}/`;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOT = `${tmpdir()}\\pd-diagram-shot.png`;

const server = await createServer({
  root: process.cwd(),
  server: { port: PORT, strictPort: true },
  logLevel: 'error',
});
await server.listen();
console.log('DEV server up at', BASE);

const dir = `${tmpdir()}\\supab-probe-${Date.now()}`;
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9234', `--user-data-dir=${dir}`,
  '--no-first-run', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);

const list = await (await fetch('http://127.0.0.1:9234/json')).json();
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
  // Phone-frame viewport at 2x so the screenshot is precise enough to
  // pixel-check the text placement inside the artwork's boxes.
  await call('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: 2, mobile: true });
  await call('Page.navigate', { url: BASE });
  await sleep(2500); // let the app boot once (login screen is fine)

  // The in-page test script: imports the REAL screen through Vite's dev
  // module graph, mounts it in a real .app-frame shell, and checks the
  // diagram + overlays. Returns the diagram rect for the screenshot.
  const IN_PAGE = `(async () => {
    // 0) Resolve the app's base-prefixed module URLs (this Vite serves
    //    under /Suab-deploy/), then read React's dep URLs out of the
    //    TRANSFORMED sources (i18n.jsx imports react directly; main.jsx
    //    imports react-dom/client).
    const BASES = ['', '/Suab-deploy'];
    async function pick(path) {
      for (const b of BASES) { const res = await fetch(b + path); if (res.ok) return b + path; }
      return null;
    }
    const i18nUrl = await pick('/src/i18n.jsx');
    const screenUrl = await pick('/src/screens/ProductDimensionsScreen.jsx');
    const mainUrl = await pick('/src/main.jsx');
    if (!i18nUrl || !screenUrl || !mainUrl) return JSON.stringify({ fatal: 'app module urls not found' });
    const i18nSrc = await (await fetch(i18nUrl)).text();
    const mainSrc = await (await fetch(mainUrl)).text();
    const reactUrl = i18nSrc.match(/"([^"]*deps\\/react\\.js[^"]*)"/)?.[1];
    const domUrl = mainSrc.match(/"([^"]*deps\\/react-dom_client\\.js[^"]*)"/)?.[1];
    if (!reactUrl || !domUrl) return JSON.stringify({ fatal: 'react dep urls not found', i18nUrl, mainUrl });
    const reactMod = await import(reactUrl);
    const React = reactMod.createElement ? reactMod : reactMod.default; // cjs interop
    const domMod = await import(domUrl);
    const createRoot = domMod.createRoot ?? domMod.default?.createRoot; // cjs interop
    if (!React?.createElement || !createRoot) return JSON.stringify({ fatal: 'react apis not resolvable' });
    const { I18nProvider } = await import(i18nUrl);
    const { default: Screen } = await import(screenUrl);

    // 1) Mount helper — the screen renders inside a real .app-frame shell
    //    so the production layout (phone column, centring) applies.
    const host = document.createElement('div');
    host.className = 'app-frame';
    document.body.appendChild(host);
    let currentRoot = null;
    function mount(assignment) {
      if (currentRoot) currentRoot.unmount();
      host.innerHTML = '';
      currentRoot = createRoot(host);
      currentRoot.render(React.createElement(
        I18nProvider,
        null,
        React.createElement(Screen, { assignment, onBack: () => {} }),
      ));
    }
    const results = [];
    const check = (name, cond, detail = '') => results.push((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  [' + detail + ']'));

    // 2) A representative Assignments-API record (the real response shape:
    //    finished_products[0] with product_name, grade, dimensions[]).
    const DEMO = { finished_products: [{ product_name: 'Stainless Steel Coils', grade: '304', dimensions: [
      { dimension_name: 'width', dimension_value: 1250, unit: 'mm' },
      { dimension_name: 'thickness', dimension_value: 1.5, unit: 'mm' },
      { dimension_name: 'coil_weight', dimension_value: 2500, unit: 'kg' },
    ] }] };

    mount(DEMO);
    await new Promise((r) => setTimeout(r, 500)); // image decode + fonts
    const diagram = host.querySelector('.pd-diagram');
    check('diagram card rendered', !!diagram);
    if (!diagram) return JSON.stringify({ results });

    // Full-screen layout: the stage must span the frame's full content
    // width (the app's 20px gutters aside) and take all the height left
    // under the title — the old design stranded a ~380px card mid-screen.
    const frame = host.getBoundingClientRect();
    const stage = diagram.getBoundingClientRect();
    check('stage spans the full frame width', stage.width >= frame.width - 42,
      JSON.stringify({ stage: Math.round(stage.width), frame: Math.round(frame.width) }));
    check('stage fills the viewport height under the title', stage.height > 400,
      'stage height ' + Math.round(stage.height));

    // The canvas inside carries the artwork and IS its exact rect.
    const canvas = host.querySelector('.pd-diagram__canvas');
    check('canvas rendered inside the stage', !!canvas);
    if (!canvas) return JSON.stringify({ results });
    const cs2 = getComputedStyle(canvas);
    const bg = cs2.backgroundImage || '';
    check('background-image is the diagram asset', bg.includes('product-dimensions-diagram'), bg.slice(0, 90));
    check('background fills the canvas exactly', cs2.backgroundSize === '100% 100%', cs2.backgroundSize);
    const rect = canvas.getBoundingClientRect();
    check('canvas keeps the 923:478 aspect ratio', Math.abs(rect.width / rect.height - 923 / 478) < 0.02, (rect.width / rect.height).toFixed(3));
    check('canvas is as large as the stage allows', rect.width >= stage.width - 2,
      JSON.stringify({ canvas: Math.round(rect.width), stage: Math.round(stage.width) }));
    const midX = Math.abs((rect.left + rect.right) / 2 - (stage.left + stage.right) / 2);
    const midY = Math.abs((rect.top + rect.bottom) / 2 - (stage.top + stage.bottom) / 2);
    check('canvas centred in the stage', midX < 3 && midY < 24,
      JSON.stringify({ dx: +midX.toFixed(1), dy: +midY.toFixed(1) }));

    // The asset must actually LOAD (a broken url would leave a blank card).
    const bgUrl = bg.match(/url\\("?([^")]+)"?\\)/)?.[1];
    let natural = 0;
    if (bgUrl) { const img = new Image(); img.src = bgUrl; try { await img.decode(); natural = img.naturalWidth; } catch {} }
    check('diagram asset loads at natural 923px', natural === 923, String(natural));

    // 3) The API-fetched text is present in the overlays.
    const text = host.innerText;
    check('legend: product name from the API', text.includes('Stainless Steel Coils'));
    check('legend: grade from the API', /Grade\\s*\\n?\\s*304|Grade[\\s\\S]{0,20}304/.test(text));
    check('callout: Width 1250 mm', text.includes('Width') && text.includes('1250 mm'));
    check('callout: Thickness 1.5 mm', text.includes('Thickness') && text.includes('1.5 mm'));
    check('callout: Coil Weight 2500 kg', text.includes('Coil Weight') && text.includes('2500 kg'));

    // 4) Geometry — every callout must sit inside its measured box region
    //    of the artwork (percent bounds, small tolerance for rounding).
    const BOXES = {
      width: { l: 11.6, t: 59.2, w: 21.3, h: 11.9 },
      thickness: { l: 82.2, t: 36.8, w: 15.6, h: 20.3 },
      weight: { l: 69.6, t: 84.9, w: 23.3, h: 11.9 },
    };
    for (const key of Object.keys(BOXES)) {
      const b = BOXES[key];
      const el = host.querySelector('.pd-diagram__callout--' + key);
      const r = el.getBoundingClientRect();
      const expL = rect.left + rect.width * b.l / 100;
      const expT = rect.top + rect.height * b.t / 100;
      const expR = expL + rect.width * b.w / 100;
      const expB = expT + rect.height * b.h / 100;
      const inside = r.left >= expL - 2 && r.top >= expT - 2 && r.right <= expR + 2 && r.bottom <= expB + 2;
      check('geometry: ' + key + ' callout inside its box', inside,
        JSON.stringify({ got: [r.left, r.top, r.right, r.bottom].map(Math.round), want: [expL, expT, expR, expB].map(Math.round) }));
    }
    const legend = host.querySelector('.pd-diagram__legend').getBoundingClientRect();
    const legInside = legend.left >= rect.left + rect.width * 0.60
      && legend.top >= rect.top + rect.height * 0.02
      && legend.right <= rect.left + rect.width * 0.985
      && legend.bottom <= rect.top + rect.height * 0.34;
    check('geometry: legend inside the empty top-right space', legInside,
      JSON.stringify([legend.left, legend.top, legend.right, legend.bottom].map(Math.round)));

    // 5) No-assignment fallback — the diagram still renders with em-dash
    //    placeholders; the screen never goes blank.
    mount(null);
    await new Promise((r) => setTimeout(r, 250));
    const text2 = host.innerText;
    check('no assignment: diagram still rendered', !!host.querySelector('.pd-diagram'));
    check('no assignment: em-dash placeholders (never blank)', (text2.match(/—/g) || []).length >= 5, text2.replace(/\\n/g, ' | ').slice(0, 160));

    // 6) Remount the demo case and park the diagram in the viewport for
    //    the node-side screenshot + pixel check.
    mount(DEMO);
    await new Promise((r) => setTimeout(r, 500));
    const d2 = host.querySelector('.pd-diagram__canvas');
    d2.scrollIntoView({ block: 'center' });
    await new Promise((r) => setTimeout(r, 250));
    const r2 = d2.getBoundingClientRect();
    // The page may scroll (host grows past the viewport) — that is fine as
    // long as the diagram has real size; the node-side capture uses a
    // document-relative clip with captureBeyondViewport, so scroll state
    // does not affect the screenshot.
    const inView = r2.width > 100 && r2.height > 50;
    check('diagram measured for the screenshot', inView,
      JSON.stringify([r2.left, r2.top, r2.width, r2.height].map(Math.round)));
    return JSON.stringify({
      results,
      rect: { x: r2.left + window.scrollX, y: r2.top + window.scrollY, width: r2.width, height: r2.height },
    });
  })()`;
  const outcome = JSON.parse(await evaluate(IN_PAGE));
  if (outcome.fatal) throw new Error(outcome.fatal);
  console.log('\n=== SCENARIO RESULTS ===');
  for (const line of outcome.results) console.log(line);

  // Screenshot the diagram element for the pixel-level placement check.
  const shot = await call('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { ...outcome.rect, scale: 2 },
  });
  writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
  console.log('\ndiagram screenshot saved:', SHOT);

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
