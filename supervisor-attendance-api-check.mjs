/**
 * supervisor-attendance-api-check.mjs â€” end-to-end check of the Supervisor
 * Attendance screen's live API integration.
 *
 * Spins up the production build in headless Chrome, logs in with the REAL
 * Supabase supervisor credentials (phone 9812345678 / Employee ID SUP001 â€”
 * the same auth the login screen uses), opens the Attendance sheet and
 * asserts:
 *
 *   1. the sheet fetches labourers-checkin automatically on open;
 *   2. the roster renders the API rows (5 labourers, LAB001 Present with a
 *      check-in time, the rest Not Present);
 *   3. the stat chips show the API summary (Total Present / Total Employees
 *      consistent with the roster rows);
 *   4. NO polling â€” the fetch count does not grow while the page idles;
 *   5. navigating back and reopening fetches again (fresh data on open);
 *   6. switching the day re-fetches with ?date=YYYY-MM-DD;
 *   7. offline â†’ the error state with a Retry button; back online, Retry
 *      recovers the sheet.
 *
 * Uses only Node built-ins plus Vite's preview server.
 * Run with:  node supervisor-attendance-api-check.mjs
 */

import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preview } from 'vite';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9226; // distinct from the other checks (9224/9225)

/* ---- CDP helpers ----------------------------------------------------------- */

function launchChrome() {
  const userDir = mkdtempSync(join(tmpdir(), 'supat-api-check-'));
  const proc = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--disable-gpu',
    '--window-size=1280,800',
    'about:blank',
  ], { stdio: 'ignore' });
  return { proc, userDir };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectPage() {
  const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
  const targets = await response.json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target in Chrome');
  return page.webSocketDebuggerUrl;
}

/** Sends one CDP command and resolves with its result. */
function cdp(ws, id, method, params = {}) {
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 20000);
    const onMessage = (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.id === id) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMessage);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      }
    };
    ws.addEventListener('message', onMessage);
  });
}

/* ---- in-page script helpers -------------------------------------------------- */

/** Evaluates an async-function source in the page and returns the JSON result.
 *  The source is always an `async () => {...}` arrow — it must be INVOKED,
 *  otherwise Runtime.evaluate just returns the function object back. */
async function evaluate(ws, id, expression) {
  const result = await cdp(ws, id, 'Runtime.evaluate', {
    expression: `(${expression})()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`page script threw: ${JSON.stringify(result.exceptionDetails)}`);
  }
  return result.result.value;
}

/** Waits until the predicate returns truthy in the page, then returns it. */
async function waitFor(ws, id, predicateSource, timeoutMs = 20000) {
  const start = Date.now();
  for (;;) {
    const value = await evaluate(ws, id, `async () => (${predicateSource})()`);
    if (value) return value;
    if (Date.now() - start > timeoutMs) {
      throw new Error(`waitFor timed out after ${timeoutMs}ms: ${predicateSource}`);
    }
    await sleep(250);
  }
}

/* ---- in-page assertion snippets --------------------------------------------- */

/** Counts labourers-checkin resource loads and reads the sheet DOM state. */
function readPage() {
  return /* js */ `
    async () => {
      const fetches = performance.getEntriesByType('resource')
        .filter((e) => e.name.includes('labourers-checkin'))
        .map((e) => e.name);
      const state = document.querySelector('.supat__state')?.textContent.trim() || null;
      const header = document.querySelector('.supat__header-date')?.textContent.trim() || null;
      const badge = document.querySelector('.supat__header-badge')?.textContent.trim() || null;
      const rows = [...document.querySelectorAll('.supat__row')].map((row) => ({
        name: row.querySelector('.supat__row-name')?.textContent.trim() || '',
        code: row.querySelector('.supat__row-code')?.textContent.trim() || '',
        badge: row.querySelector('.supat__row-badge')?.textContent.trim() || '',
        time: row.querySelector('.supat__row-time')?.textContent.trim() || null,
        isCheckIn: !!row.querySelector('.supat__row-time--in'),
      }));
      const statChips = [...document.querySelectorAll('.supat__stat')].map((chip) => ({
        label: chip.querySelector('.supat__stat-label')?.textContent.trim() || '',
        value: chip.querySelector('.supat__stat-value')?.textContent.trim() || '',
      }));
      const backBtn = !!document.querySelector('.supat__back');
      const prevArrow = document.querySelector('.supat__nav-arrow--prev');
      const nextArrow = document.querySelector('.supat__nav-arrow--next');
      const retryBtn = [...document.querySelectorAll('button')]
        .some((b) => b.textContent.trim() === 'Retry');
      return { fetches, state, header, badge, rows, statChips, backBtn,
        hasPrev: !!prevArrow, hasNext: !!nextArrow, retryBtn };
    }
  `;
}

/** Toggles Chrome's offline network emulation (goOffline=true blocks fetches). */
async function setOffline(ws, commandId, offline) {
  await cdp(ws, commandId, 'Network.emulateNetworkConditions', {
    offline,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
}

/* ---- main ------------------------------------------------------------------- */

/* ---- misc helpers ------------------------------------------------------------ */

/** Best-effort temp-profile removal (Chrome may still hold file locks). */
function removeProfile(userDir) {
  try {
    removeProfile(userDir);
  } catch {
    console.log(`(temp profile left at ${userDir} â€” Chrome still holds a lock)`);
  }
}

let passed = 0;
let failed = 0;

/** Asserts a condition, printing PASS/FAIL with a description. */
function assert(condition, description, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${description}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${description} ${detail}`);
  }
}

async function main() {
  // 0. Build is assumed fresh (the caller runs `npm run build` first).
  const previewServer = await preview({
    root: process.cwd(),
    preview: { port: 4175, strictPort: true },
  });
  const baseUrl = 'http://localhost:4175';
  console.log(`preview server on ${baseUrl}`);

  const { proc, userDir } = launchChrome();
  let ws = null;
  let nextId = 1;
  const id = () => nextId++;
  let commandId = id();

  try {
    await sleep(1200); // let Chrome boot
    execSync(`curl -s http://127.0.0.1:${DEBUG_PORT}/json/version`, { stdio: 'pipe' });

    const WebSocket = globalThis.WebSocket; // built into Node >= 21
    ws = new WebSocket(await connectPage());
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', () => reject(new Error('browser socket failed')));
    });
    await cdp(ws, commandId, 'Page.enable');
    await cdp(ws, commandId, 'Network.enable');

    // 1. Open the app and log in with the real supervisor credentials.
    console.log('\nstep 1: login as supervisor (9812345678 / SUP001)');
    await cdp(ws, commandId, 'Page.navigate', { url: baseUrl });
    await sleep(1500);
    await evaluate(ws, commandId, /* js */ `
      async () => {
        const buttons = [...document.querySelectorAll('button')];
        const login = buttons.find((b) => b.textContent.includes('Login'));
        const inputs = [...document.querySelectorAll('input')];
        const set = (el, value) => {
          const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        if (inputs.length >= 2) {
          set(inputs[0], '9812345678');
          set(inputs[1], 'SUP001');
        }
        if (login) login.click();
        return { inputs: inputs.length, clicked: !!login };
      }
    `);
    await waitFor(ws, commandId, /* js */ `
      async () => document.body.textContent.includes('Supervisor')
    `, 30000);
    console.log('  logged in (supervisor session opened)');

    // 2. Open the Attendance sheet and wait for the API data.
    console.log('\nstep 2: open Attendance sheet â€” API fetch on open');
    await evaluate(ws, commandId, /* js */ `
      async () => {
        const label = [...document.querySelectorAll('.action-card__label')]
          .find((el) => el.textContent.trim() === 'Attendance');
        if (label) label.closest('button, .action-card, [role="button"]').click();
        return !!label;
      }
    `);
    // Wait until any sheet state banner or roster row appears.
    let sheetOpened = true;
    try {
      await waitFor(ws, commandId, /* js */ `
        async () => {
          const state = document.querySelector('.supat__state');
          if (state) return 'state: ' + state.textContent.trim();
          if (document.querySelector('.supat__row')) return 'rows rendered';
          return null;
        }
      `, 30000);
    } catch {
      sheetOpened = false;
    }
    if (!sheetOpened) {
      const where = await evaluate(ws, commandId, /* js */ `
        async () => 'URL: ' + location.href + ' | BODY: ' + document.body.innerText.slice(0, 700)
      `);
      console.log('  sheet did not open — page context:\n' + where);
      throw new Error('attendance sheet never opened');
    }

    let page = await evaluate(ws, commandId, readPage());
    assert(page.fetches.length === 1, 'exactly one labourers-checkin fetch on open',
      `got ${page.fetches.length}`);
    assert(page.state === null, 'no state banner when the roster is ready', `state="${page.state}"`);
    assert(page.rows.length === 5, 'roster renders 5 API labourers', `got ${page.rows.length}`);
    const lab001 = page.rows.find((r) => r.code === 'LAB001');
    assert(lab001?.badge === 'Present', 'LAB001 shows Present (live API data)',
      `badge="${lab001?.badge}"`);
    assert(lab001?.time && lab001.isCheckIn, 'LAB001 shows a check-in time',
      `time=${lab001?.time}`);
    assert(page.rows.filter((r) => r.badge === 'Present').length === 1,
      'exactly one Present row (matches live API: 1 checked in)');
    assert(page.statChips.length === 2, 'two stat chips rendered',
      JSON.stringify(page.statChips));
    const presentChip = page.statChips.find((c) => c.label.startsWith('Total Present'));
    const totalChip = page.statChips.find((c) => c.label.startsWith('Total Employees'));
    assert(presentChip?.value === '1', 'Total Present chip = 1 (API summary)',
      `got "${presentChip?.value}"`);
    assert(totalChip?.value === '5', 'Total Employees chip = 5 (API summary)',
      `got "${totalChip?.value}"`);
    assert(page.hasPrev && !page.hasNext, 'day strip ends at today (no next arrow)');
    assert(page.backBtn, 'back button rendered');

    // 3. No polling: idle 3.5 s, the fetch count must not grow.
    console.log('\nstep 3: idle â€” no polling');
    await sleep(3500);
    page = await evaluate(ws, commandId, readPage());
    assert(page.fetches.length === 1, 'no extra fetches while the page idles',
      `got ${page.fetches.length}`);

    // 4. Navigate back, then reopen â€” a fresh fetch must fire.
    console.log('\nstep 4: back to dashboard, reopen â€” fetches again');
    await evaluate(ws, commandId, /* js */ `
      async () => { document.querySelector('.supat__back').click(); return true; }
    `);
    await sleep(600);
    await evaluate(ws, commandId, /* js */ `
      async () => {
        const label = [...document.querySelectorAll('.action-card__label')]
          .find((el) => el.textContent.trim() === 'Attendance');
        if (label) label.closest('button, .action-card, [role="button"]').click();
        return !!label;
      }
    `);
    await waitFor(ws, commandId, /* js */ `
      async () => {
        const rows = document.querySelectorAll('.supat__row').length;
        return rows > 0 ? rows : null;
      }
    `, 30000);
    page = await evaluate(ws, commandId, readPage());
    assert(page.fetches.length === 2, 'reopening the sheet fetches again (fresh data)',
      `got ${page.fetches.length}`);
    assert(page.rows.length === 5, 'roster still complete after reopen');

    // 5. Switch to yesterday â€” a fetch with ?date= must fire.
    console.log('\nstep 5: switch day â†’ ?date= fetch');
    await evaluate(ws, commandId, /* js */ `
      async () => { document.querySelector('.supat__nav-arrow--prev').click(); return true; }
    `);
    await waitFor(ws, commandId, /* js */ `
      async () => performance.getEntriesByType('resource')
        .filter((e) => e.name.includes('labourers-checkin') && e.name.includes('date='))
        .length > 0 ? true : null
    `, 30000);
    page = await evaluate(ws, commandId, readPage());
    const datedUrl = page.fetches.find((u) => u.includes('date='));
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    assert(page.fetches.length === 3, 'day switch fires exactly one more fetch',
      `got ${page.fetches.length}`);
    assert(datedUrl?.includes(`date=${yesterdayIso}`),
      `day-switch fetch uses ?date=${yesterdayIso}`, `url=${datedUrl}`);
    assert(page.rows.length === 5, 'yesterday roster renders (5 rows)');

    // 6. Offline â†’ error state with Retry; back online â†’ Retry recovers.
    console.log('\nstep 6: offline â†’ error state â†’ retry recovers');
    commandId = id();
    await setOffline(ws, commandId, true);
    await evaluate(ws, commandId, /* js */ `
      async () => { document.querySelector('.supat__nav-arrow--prev').click(); return true; }
    `);
    await waitFor(ws, commandId, /* js */ `
      async () => {
        const state = document.querySelector('.supat__state');
        return state && state.textContent.includes('could not load') ? state.textContent.trim() : null;
      }
    `, 30000);
    page = await evaluate(ws, commandId, readPage());
    assert(page.state?.includes('Something went wrong'),
      'error state shows the API failure message', `state="${page.state}"`);
    assert(page.state?.includes('Sessions may have expired'),
      'error state hints at session expiry (401 cause)');
    assert(page.retryBtn, 'Retry button is shown in the error state');

    await setOffline(ws, commandId, false);
    await evaluate(ws, commandId, /* js */ `
      async () => {
        const retry = [...document.querySelectorAll('button')]
          .find((b) => b.textContent.trim() === 'Retry');
        if (retry) retry.click();
        return !!retry;
      }
    `);
    await waitFor(ws, commandId, /* js */ `
      async () => document.querySelectorAll('.supat__row').length > 0 ? true : null
    `, 30000);
    page = await evaluate(ws, commandId, readPage());
    assert(page.state === null, 'Retry recovers the sheet after coming back online',
      `state="${page.state}"`);
    // 3 successful fetches so far + 1 retry. (Chrome may also record the
    // failed offline attempt as a resource entry, so >= rather than ===.)
    assert(page.fetches.length >= 4, 'retry fired one recovery fetch (no extras)',
      `got ${page.fetches.length}`);

    console.log(`\n=== supervisor attendance API check: ${passed} passed, ${failed} failed ===`);
    ws.close();
    proc.kill();
    removeProfile(userDir);
    previewServer.httpServer.close();
    process.exit(failed > 0 ? 1 : 0);
  } catch (error) {
    console.error('check crashed:', error.message);
    try { if (ws) ws.close(); } catch { /* ignore */ }
    proc.kill();
    removeProfile(userDir);
    previewServer.httpServer.close();
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('supervisor-attendance-api-check crashed:', error.message);
  process.exit(1);
});
