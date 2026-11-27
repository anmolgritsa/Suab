/**
 * supervisor-attendance.test.mjs — node-based check of the supervisor
 * attendance API client (utils/supervisorApi.js).
 *
 * The Supervisor Attendance screen no longer reads the local demo data
 * layer: it fetches the sheet from the supervisor edge function
 * (GET /functions/v1/supervisor/labourers-checkin) whenever it opens and
 * whenever the chosen day changes. This test covers:
 *   1. no session → an immediate coded API error with NO fetch at all;
 *   2. request shape — GET …/functions/v1/supervisor/labourers-checkin
 *      with the Authorization bearer header, ?date=YYYY-MM-DD appended for
 *      a chosen day and omitted for today;
 *   3. success — resolves { labourers, summary } from the API body (the
 *      summary normalized to { total, present, absent }, null when the API
 *      sends none, non-array data → empty roster);
 *   4. 401 → refreshAuth() runs once and the call is retried with the
 *      fresh token (and the new session persisted);
 *   5. network failure / 5xx → the coded API error; a malformed 200 body
 *      resolves empty (the app-wide client convention, no crash).
 *
 * Run with:  node tests/supervisor-attendance.test.mjs
 */

import assert from 'node:assert/strict';

let passed = 0;
let failed = 0;
function ok(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name}${detail ? '  [' + detail + ']' : ''}`); }
}

// --- Simulate localStorage before importing the ESM modules under test.
// NOTE: utils/storage.js calls `window.localStorage`, so localStorage must
// live ON the window object (a bare global won't do).
const store = new Map();
const localStorageStub = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(String(k), String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window = {
  dispatchEvent() {},
  addEventListener() {},
  localStorage: localStorageStub,
};
globalThis.localStorage = localStorageStub;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.detail = opts.detail;
  }
};

// --- fetch stub: dispatches on URL — the token-refresh endpoint vs the
// supervisor check-ins endpoint. Check-in responses are scripted per
// scenario (a queue for the 401→refresh→retry flow, a default otherwise).
let fetchCalls = [];
let checkinQueue = [];
let checkinDefault = null;
let refreshResponse = { ok: true, json: { access_token: 'tok-2', refresh_token: 'rt-2' } };

const success = (json) => ({ ok: true, status: 200, json });

globalThis.fetch = async (url, options) => {
  fetchCalls.push({ url: String(url), options });
  if (String(url).includes('/auth/v1/token')) {
    if (refreshResponse.reject) throw refreshResponse.reject;
    return {
      ok: refreshResponse.ok ?? true,
      status: refreshResponse.status ?? 200,
      json: async () => refreshResponse.json ?? null,
    };
  }
  const scripted = checkinQueue.length > 0 ? checkinQueue.shift() : checkinDefault;
  if (scripted?.reject) throw scripted.reject;
  if (scripted?.jsonThrow) {
    return { ok: true, status: 200, json: async () => { throw new Error('bad json'); } };
  }
  return {
    ok: scripted?.ok ?? false,
    status: scripted?.status ?? 500,
    json: async () => scripted?.json ?? null,
  };
};

const { getSupabaseAuth, saveSupabaseAuth } = await import('../src/utils/storage.js');
const { fetchLabourersCheckIn, SUPERVISOR_ERROR } = await import('../src/utils/supervisorApi.js');

console.log('# supervisor attendance API client test');

// The body the edge function actually returns (observed live).
const LIVE_BODY = {
  data: [
    { id: 'u-1', labour_name: 'Ramesh Kumar', employee_code: 'LAB001', phone: '919876540010', date: '2026-11-27', check_in: '2026-11-27T10:15:59.507+00:00', check_out: '', status: 'present', attendance_id: 'a-1' },
    { id: 'u-2', labour_name: 'Amit Sharma', employee_code: 'LAB002', phone: '9876540011', date: '2026-11-27', check_in: '', check_out: '', status: null, attendance_id: null },
  ],
  summary: { date: '2026-11-27', total_labourers: 5, checked_in: 1, not_checked_in: 4 },
};

// 1) No session → coded error, zero fetches.
{
  store.clear();
  fetchCalls = [];
  let error = null;
  try { await fetchLabourersCheckIn('2026-11-27'); } catch (e) { error = e; }
  ok('no session rejects with the API code', error?.code === SUPERVISOR_ERROR.API, String(error?.code));
  ok('no session makes no fetch', fetchCalls.length === 0, String(fetchCalls.length));
}

// 2+3) Success for a chosen day — request shape + normalized result.
{
  store.clear();
  saveSupabaseAuth({ accessToken: 'tok-1', refreshToken: 'rt-1', expiresAt: null });
  fetchCalls = [];
  checkinQueue = [];
  checkinDefault = success(LIVE_BODY);
  const result = await fetchLabourersCheckIn('2026-11-26');
  ok('one fetch call', fetchCalls.length === 1, String(fetchCalls.length));
  const call = fetchCalls[0];
  ok('GET method', call.options?.method === 'GET', String(call.options?.method));
  ok('endpoint path', call.url.includes('/functions/v1/supervisor/labourers-checkin'), call.url);
  ok('date param appended for the chosen day', call.url.endsWith('?date=2026-11-26'), call.url);
  ok('bearer token sent', call.options?.headers?.Authorization === 'Bearer tok-1', String(call.options?.headers?.Authorization));
  ok('resolves the labourer records', Array.isArray(result.labourers)
    && result.labourers.length === 2
    && result.labourers[0]?.employee_code === 'LAB001'
    && result.labourers[0]?.labour_name === 'Ramesh Kumar');
  ok('summary normalized to total/present/absent',
    result.summary?.total === 5 && result.summary?.present === 1 && result.summary?.absent === 4,
    JSON.stringify(result.summary));
}

// Today (no dateKey) — the URL carries no ?date=.
{
  fetchCalls = [];
  await fetchLabourersCheckIn();
  ok('today omits the date param', fetchCalls.length === 1 && !fetchCalls[0].url.includes('?date='), fetchCalls[0]?.url);
}

// Summary null when the API sends none; non-array data → empty roster.
{
  fetchCalls = [];
  checkinDefault = success({ data: LIVE_BODY.data });
  let result = await fetchLabourersCheckIn('2026-11-26');
  ok('missing summary → null', result.summary === null);
  ok('records still resolve without a summary', result.labourers.length === 2);

  checkinDefault = success({ data: 'not-an-array' });
  result = await fetchLabourersCheckIn('2026-11-26');
  ok('non-array data → empty roster', Array.isArray(result.labourers) && result.labourers.length === 0);
}
// 4) 401 → refresh once, retry with the fresh token.
{
  store.clear();
  saveSupabaseAuth({ accessToken: 'expired', refreshToken: 'rt-1', expiresAt: null });
  fetchCalls = [];
  checkinQueue = [
    { ok: false, status: 401, json: { code: 'UNAUTHORIZED_INVALID_JWT_FORMAT', message: 'Invalid JWT' } },
    success(LIVE_BODY),
  ];
  checkinDefault = success(LIVE_BODY);
  const result = await fetchLabourersCheckIn('2026-11-26');
  ok('401 triggers refresh + retry (3 calls)', fetchCalls.length === 3, String(fetchCalls.length));
  ok('refresh endpoint called once', fetchCalls.filter((c) => c.url.includes('/auth/v1/token')).length === 1);
  const retryCall = fetchCalls[2];
  ok('retry uses the fresh token', retryCall?.options?.headers?.Authorization === 'Bearer tok-2', String(retryCall?.options?.headers?.Authorization));
  ok('retry keeps the date param', retryCall?.url.endsWith('?date=2026-11-26'), retryCall?.url);
  ok('retry resolves the sheet', result.labourers.length === 2 && result.summary?.total === 5);
  ok('new session persisted', getSupabaseAuth()?.accessToken === 'tok-2' && getSupabaseAuth()?.refreshToken === 'rt-2');
}

// 5) Failures → the coded API error.
{
  store.clear();
  saveSupabaseAuth({ accessToken: 'tok-1', refreshToken: 'rt-1', expiresAt: null });

  fetchCalls = [];
  checkinQueue = [];
  checkinDefault = { ok: false, status: 500, json: null };
  let error = null;
  try { await fetchLabourersCheckIn('2026-11-26'); } catch (e) { error = e; }
  ok('5xx rejects with the API code', error?.code === SUPERVISOR_ERROR.API, String(error?.code));
  ok('5xx does not refresh', fetchCalls.length === 1, String(fetchCalls.length));

  fetchCalls = [];
  checkinDefault = { reject: new Error('network down') };
  error = null;
  try { await fetchLabourersCheckIn('2026-11-26'); } catch (e) { error = e; }
  ok('network failure rejects with the API code', error?.code === SUPERVISOR_ERROR.API, String(error?.code));

  fetchCalls = [];
  checkinDefault = { jsonThrow: true };
  // A 200 with an unparseable body resolves EMPTY (no crash) — the same
  // convention as the other edge-function clients (assignmentsApi).
  const empty = await fetchLabourersCheckIn('2026-11-26');
  ok('malformed 200 body → empty roster, no crash', Array.isArray(empty.labourers) && empty.labourers.length === 0);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
