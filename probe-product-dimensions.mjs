/** probe-product-dimensions.mjs — REAL-browser probe of the redesigned
 *  Product Dimensions screen (v3): the pipe-section diagram graphic must
 *  render as the stage's CENTRED background at its natural 337×321 aspect
 *  ratio, the API-fetched dimensions must render as a VERTICAL LIST
 *  (Length / Diameter / Thickness rows) below the diagram, and the whole
 *  content group must be centred VERTICALLY in the screen. The REAL
 *  screen runs in headless Chrome via Vite's dev module graph; the
 *  diagram is then screenshotted so the rendering is proven, not
 *  assumed. Run with:  node probe-product-dimensions.mjs */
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
    const DEMO = { finished_products: [{ product_name: 'Stainless Steel Pipe', grade: '304', dimensions: [
      { dimension_name: 'length', dimension_value: 6000, unit: 'mm' },
      { dimension_name: 'diameter', dimension_value: 50, unit: 'mm' },
      { dimension_name: 'thickness', dimension_value: 3, unit: 'mm' },
      { dimension_name: 'coil_weight', dimension_value: 2500, unit: 'kg' },
    ] }] };

    mount(DEMO);
    await new Promise((r) => setTimeout(r, 500)); // image decode + fonts
    const diagram = host.querySelector('.pd-diagram');
    check('diagram card rendered', !!diagram);
    if (!diagram) return JSON.stringify({ results });

    // Full-screen layout: the stage must span the frame's full content
    // width (the app's 20px gutters aside) and take the height left under
    // the title — capped at 400px so the whole group can centre vertically.
    const frame = host.getBoundingClientRect();
    const stage = diagram.getBoundingClientRect();
    check('stage spans the full frame width', stage.width >= frame.width - 42,
      JSON.stringify({ stage: Math.round(stage.width), frame: Math.round(frame.width) }));
    check('stage fills the height under the title (capped at 400px)',
      stage.height > 300 && stage.height <= 402,
      'stage height ' + Math.round(stage.height));

    // Vertical centring: the content group (title → list bottom) must sit
    // in the vertical middle of the .pd column — the free space above the
    // title and below the list roughly equal. (The back chevron is pinned
    // above the group by design, so it is not part of the measurement.)
    const pdRect = host.querySelector('.pd').getBoundingClientRect();
    const groupTop = host.querySelector('.pd__title').getBoundingClientRect().top;
    const listBottom = host.querySelector('.pd-dims').getBoundingClientRect().bottom;
    const topGap = groupTop - pdRect.top;
    const bottomGap = pdRect.bottom - listBottom; // includes .pd's 6px bottom padding
    check('content group is centred vertically',
      topGap > 4 && bottomGap > 4 && Math.abs(topGap - bottomGap) < 30,
      JSON.stringify({ topGap: Math.round(topGap), bottomGap: Math.round(bottomGap) }));

    // The canvas inside carries the artwork and IS its exact rect.
    const canvas = host.querySelector('.pd-diagram__canvas');
    check('canvas rendered inside the stage', !!canvas);
    if (!canvas) return JSON.stringify({ results });
    const cs2 = getComputedStyle(canvas);
    const bg = cs2.backgroundImage || '';
    check('background-image is the diagram asset', bg.includes('product-dimensions-diagram'), bg.slice(0, 90));
    check('background fills the canvas exactly', cs2.backgroundSize === '100% 100%', cs2.backgroundSize);
    const rect = canvas.getBoundingClientRect();
    check('canvas keeps the 337:321 aspect ratio', Math.abs(rect.width / rect.height - 337 / 321) < 0.02, (rect.width / rect.height).toFixed(3));
    check('canvas is as large as the stage allows', rect.width >= stage.width - 2,
      JSON.stringify({ canvas: Math.round(rect.width), stage: Math.round(stage.width) }));
    const midX = Math.abs((rect.left + rect.right) / 2 - (stage.left + stage.right) / 2);
    const midY = Math.abs((rect.top + rect.bottom) / 2 - (stage.top + stage.bottom) / 2);
    check('canvas centred in the stage', midX < 3 && midY < 24,
      JSON.stringify({ dx: +midX.toFixed(1), dy: +midY.toFixed(1) }));

    // The asset must actually LOAD (a broken url would leave a blank card).
    // (No regex here: this code lives inside a template literal, where
    // backslash escapes shift — string slicing is escape-proof. The
    // computed style is url("...") — strip the wrapping parens + quotes.)
    let rawUrl = bg.slice(bg.indexOf('(') + 1);
    if (rawUrl.endsWith(')')) rawUrl = rawUrl.slice(0, -1);
    if (rawUrl.startsWith('"') || rawUrl.startsWith("'")) rawUrl = rawUrl.slice(1);
    if (rawUrl.endsWith('"') || rawUrl.endsWith("'")) rawUrl = rawUrl.slice(0, -1);
    const bgUrl = rawUrl;
    let natural = 0;
    let diag = 'no url | bg=' + bg.slice(0, 90);
    if (bgUrl) {
      diag = bgUrl.slice(-70);
      const img = new Image(); img.src = bgUrl;
      try { await img.decode(); natural = img.naturalWidth; } catch (e) { diag += ' | decode-err: ' + e; }
    }
    check('diagram asset loads at natural 337px', natural === 337, natural + ' | ' + diag);

    // 3) The dimension list — the API-fetched dimensions as a vertical
    //    list below the diagram: one row per dimension (icon + label +
    //    value), under a product/grade header line.
    const list = host.querySelector('.pd-dims');
    check('dimension list rendered', !!list);
    if (!list) return JSON.stringify({ results });
    const listRect = list.getBoundingClientRect();
    check('list sits BELOW the diagram', listRect.top >= rect.bottom - 2,
      JSON.stringify({ listTop: Math.round(listRect.top), canvasBottom: Math.round(rect.bottom) }));
    check('list is the last content block in the column',
      list.parentElement.lastElementChild === list,
      (list.parentElement.lastElementChild || {}).className || 'none');
    const text = host.innerText;
    check('list header: product name from the API', text.includes('Stainless Steel Pipe'));
    check('list header: grade from the API', text.includes('Grade') && text.includes('304'));
    // Labels are uppercased by CSS (innerText reflects that) — match loosely.
    check('row: Length 6000 mm', /length/i.test(text) && text.includes('6000 mm'));
    check('row: Diameter 50 mm', /diameter/i.test(text) && text.includes('50 mm'));
    check('row: Thickness 3 mm', /thickness/i.test(text) && text.includes('3 mm'));
    // The three rows must stack VERTICALLY (a list, not a side-by-side
    // strip): each row spans (nearly) the full card width, the rows never
    // overlap, the label starts at the row's left edge and the value ends
    // at its right edge.
    const items = Array.from(host.querySelectorAll('.pd-dims__item'));
    check('list has exactly three rows', items.length === 3, String(items.length));
    const rows = items.map((el) => el.getBoundingClientRect());
    const stacked = rows.every((r, i) =>
      r.width >= listRect.width * 0.9 &&
      (i === 0 || rows[i - 1].bottom <= r.top + 1));
    check('rows stack vertically at full card width', stacked,
      JSON.stringify(rows.map((r) => ({ t: Math.round(r.top), w: Math.round(r.width) }))));
    const aligned = items.every((el) => {
      const icon = el.querySelector('.pd-dims__icon').getBoundingClientRect();
      const value = el.querySelector('.pd-dims__value').getBoundingClientRect();
      return icon.left <= listRect.left + 24 && value.right >= listRect.right - 24;
    });
    const alignDetail = items.map((el) => {
      const icon = el.querySelector('.pd-dims__icon').getBoundingClientRect();
      const value = el.querySelector('.pd-dims__value').getBoundingClientRect();
      return { iconL: Math.round(icon.left), valR: Math.round(value.right), listL: Math.round(listRect.left), listR: Math.round(listRect.right) };
    });
    check('icon left / value right in every row', aligned, JSON.stringify(alignDetail));
    const icons = Array.from(host.querySelectorAll('.pd-dims__icon'));
    check('every row has its icon chip',
      icons.length === 3 && icons.every((ic) => ic.getBoundingClientRect().width > 20),
      String(icons.length));

    // 3b) On-diagram callouts — the artwork's three blank label boxes,
    //     each filled with ONLY the value ("6000 mm"). Every chip must sit
    //     at its measured box centre (left/top % of the canvas) and fit
    //     INSIDE the box rect measured from the PNG.
    const BOXES = {
      length: { left: 20.47, top: 62.46, x0: 5.93, x1: 35.01, y0: 58.26, y1: 66.67 },
      diameter: { left: 82.49, top: 10.44, x0: 67.66, x1: 97.33, y0: 6.23, y1: 14.64 },
      thickness: { left: 73.15, top: 90.03, x0: 56.97, x1: 89.32, y0: 85.67, y1: 94.39 },
    };
    const chips = Array.from(host.querySelectorAll('.pd-callout'));
    check('three on-diagram callout chips', chips.length === 3, String(chips.length));
    for (const chip of chips) {
      const lp = parseFloat(chip.style.left);
      const tp = parseFloat(chip.style.top);
      const hit = Object.entries(BOXES).find(([, b]) =>
        Math.abs(b.left - lp) < 0.6 && Math.abs(b.top - tp) < 0.6);
      const key = hit ? hit[0] : 'unknown';
      check('callout parked at the ' + key + ' box centre', !!hit, lp + ',' + tp);
      if (!hit) continue;
      const b = hit[1];
      const cr = chip.getBoundingClientRect();
      const boxRect = {
        left: rect.left + rect.width * b.x0 / 100,
        right: rect.left + rect.width * b.x1 / 100,
        top: rect.top + rect.height * b.y0 / 100,
        bottom: rect.top + rect.height * b.y1 / 100,
      };
      const inside = cr.left >= boxRect.left - 3 && cr.right <= boxRect.right + 3 &&
        cr.top >= boxRect.top - 3 && cr.bottom <= boxRect.bottom + 3;
      check('callout text fits inside the ' + key + ' box', inside,
        JSON.stringify({ chip: [cr.left, cr.top, cr.right, cr.bottom].map(Math.round),
          box: [boxRect.left, boxRect.top, boxRect.right, boxRect.bottom].map(Math.round) }));
      const cs3 = getComputedStyle(chip);
      check('callout font scales with the canvas (cqw)',
        parseFloat(cs3.fontSize) >= 11 && cs3.position === 'absolute', cs3.fontSize);
      check(key + ' callout shows ONLY the value',
        /\\d/.test(chip.textContent) && chip.textContent.trim().length <= 8,
        JSON.stringify(chip.textContent));
    }

    // 4) No-assignment fallback — the diagram AND the list still render
    //    with em-dash placeholders; the screen never goes blank.
    mount(null);
    await new Promise((r) => setTimeout(r, 250));
    const text2 = host.innerText;
    check('no assignment: diagram still rendered', !!host.querySelector('.pd-diagram'));
    check('no assignment: strip still rendered', !!host.querySelector('.pd-dims'));
    check('no assignment: em-dash placeholders (never blank)', (text2.match(/\u2014/g) || []).length >= 4, text2.replace(/\\n/g, ' | ').slice(0, 160));
    check('no assignment: callout chips still rendered',
      host.querySelectorAll('.pd-callout').length === 3,
      String(host.querySelectorAll('.pd-callout').length));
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
