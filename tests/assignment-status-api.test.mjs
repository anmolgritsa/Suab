/**
 * assignment-status-api.test.mjs — regression test for the assignment
 * status PATCH (the Machine Allotment screen's accept → in_progress call).
 *
 * Covered here:
 *   1. updateAssignmentStatus() — PATCH /assignments/status with the saved
 *      Supabase JWT + Content-Type and the body
 *      { assignment_id, status: 'in_progress' }; unwraps the response's
 *      `data` record.
 *   2. A missing assignment id → throws BEFORE anything is sent.
 *   3. Failures (5xx / network) → an Error with code ASSIGNMENTS_ERROR.API
 *      (the screen's error note + retry), never a silent proceed.
 *   4. A 401 → the session is refreshed once via /auth/v1/token and the
 *      PATCH retried with the fresh token; the new session is persisted.
 *   5. A 200 with an unparsable body → resolves null (graceful).
 *
 * Run with:  node tests/assignment-status-api.test.mjs
 */

let passed = 0;
let failed = 0;
function ok(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name}${detail ? '  [' + detail + ']' : ''}`); }
}

// --- Browser-ish globals BEFORE importing the modules under test (the
// storage layer touches window.localStorage).
const store = new Map();
globalThis.window = {
  dispatchEvent() {},
  addEventListener() {},
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(k),
  },
};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(String(k), String(v)),
  removeItem: (k) => store.delete(k),
};

// --- Mock fetch: a queue of responders; the refresh endpoint is answered
// separately so a 401 → refresh → retry can be driven end to end.
let fetchCalls = [];
let statusQueue = [];
let refreshResponse = null;
globalThis.fetch = async (url, options = {}) => {
  const call = { url: String(url), options };
  fetchCalls.push(call);
  if (String(url).includes('/auth/v1/token')) {
    if (!refreshResponse) throw new Error('unexpected refresh call');
    return refreshResponse();
  }
  const next = statusQueue.shift();
  if (!next) throw new Error('unexpected call: ' + url);
  if (next.reject) throw next.reject;
  return {
    ok: next.ok ?? true,
    status: next.status ?? 200,
    json: next.jsonThrow ? async () => { throw new Error('bad json'); } : async () => next.body ?? null,
  };
};
function queueStatus(responses) { statusQueue.push(...responses); }
function refreshWith(body, ok = true, status = 200) {
  refreshResponse = () => ({ ok, status, json: async () => body });
}

const { updateAssignmentStatus, ASSIGNMENTS_ERROR } = await import('../src/utils/assignmentsApi.js');
const { saveSupabaseAuth, getSupabaseAuth } = await import('../src/utils/storage.js');

// A valid, unexpired session so the happy path needs no refresh.
saveSupabaseAuth({
  accessToken: 'tok-1',
  refreshToken: 'rt-1',
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
});

console.log('# Assignment status PATCH — accept → in_progress');

/* ### section-tests */
const RECORD = { id: 'asg-uuid-1', machine_number: 'M-01', status: 'pending' };

// 1) Success — PATCH to /assignments/status with the JWT + JSON body; the
//    response's `data` record is unwrapped and returned.
{
  queueStatus([{ body: { data: RECORD } }]);
  const result = await updateAssignmentStatus('asg-uuid-1', 'in_progress');
  ok('api: resolves with the response data record', JSON.stringify(result) === JSON.stringify(RECORD));
  ok('api: hits the status endpoint', fetchCalls[0].url.endsWith('/functions/v1/assignments/status'), fetchCalls[0].url);
  ok('api: sends PATCH', fetchCalls[0].options.method === 'PATCH', fetchCalls[0].options.method);
  ok('api: sends the Bearer JWT', fetchCalls[0].options.headers.Authorization === 'Bearer tok-1');
  ok('api: sends Content-Type json', fetchCalls[0].options.headers['Content-Type'] === 'application/json');
  ok('api: body carries assignment_id + status', fetchCalls[0].options.body === JSON.stringify({ assignment_id: 'asg-uuid-1', status: 'in_progress' }), fetchCalls[0].options.body);
}

// 2) A missing id → throws BEFORE anything is sent (no fetch at all).
{
  fetchCalls = [];
  let err = null;
  try { await updateAssignmentStatus(null); } catch (e) { err = e; }
  ok('api: missing id → throws code API', err?.code === ASSIGNMENTS_ERROR.API, String(err));
  ok('api: missing id sends nothing', fetchCalls.length === 0, String(fetchCalls.length));
}

// 3) Failures → the coded API error (the screen's error note + retry).
{
  queueStatus([{ ok: false, status: 500 }]);
  let err = null;
  try { await updateAssignmentStatus('asg-uuid-1'); } catch (e) { err = e; }
  ok('api: 500 → throws code API', err?.code === ASSIGNMENTS_ERROR.API, String(err?.code));

  queueStatus([{ reject: new Error('network down') }]);
  err = null;
  try { await updateAssignmentStatus('asg-uuid-1'); } catch (e) { err = e; }
  ok('api: network failure → throws code API', err?.code === ASSIGNMENTS_ERROR.API, String(err?.code));
}

// 4) 401 → refresh once via /auth/v1/token, retry with the fresh token.
{
  saveSupabaseAuth({ accessToken: 'tok-1', refreshToken: 'rt-1', expiresAt: Math.floor(Date.now() / 1000) + 3600 });
  fetchCalls = [];
  refreshWith({ access_token: 'tok-2', refresh_token: 'rt-2', expires_at: Math.floor(Date.now() / 1000) + 3600 });
  queueStatus([{ ok: false, status: 401 }, { body: { data: RECORD } }]);
  const result = await updateAssignmentStatus('asg-uuid-1');
  ok('401: retry resolves the record', JSON.stringify(result) === JSON.stringify(RECORD));
  ok('401: exactly 3 calls (patch + refresh + retry)', fetchCalls.length === 3, String(fetchCalls.length));
  ok('401: refresh endpoint called once', fetchCalls.filter((c) => c.url.includes('/auth/v1/token')).length === 1);
  ok('401: retry uses the fresh token', fetchCalls[2].options.headers.Authorization === 'Bearer tok-2', fetchCalls[2].options.headers.Authorization);
  ok('401: retry keeps the body', fetchCalls[2].options.body === JSON.stringify({ assignment_id: 'asg-uuid-1', status: 'in_progress' }));
  ok('401: new session persisted', getSupabaseAuth()?.accessToken === 'tok-2' && getSupabaseAuth()?.refreshToken === 'rt-2');
}

// 5) 401 whose refresh also fails → the coded API error, not a crash.
{
  saveSupabaseAuth({ accessToken: 'tok-1', refreshToken: 'rt-1', expiresAt: Math.floor(Date.now() / 1000) + 3600 });
  fetchCalls = [];
  refreshWith({}, false, 400);
  queueStatus([{ ok: false, status: 401 }]);
  let err = null;
  try { await updateAssignmentStatus('asg-uuid-1'); } catch (e) { err = e; }
  ok('401: failed refresh → throws code API', err?.code === ASSIGNMENTS_ERROR.API, String(err?.code));
}

// 6) A 200 with an unparsable body resolves null (graceful, no crash).
{
  queueStatus([{ jsonThrow: true }]);
  ok('api: unparsable 200 body → null', (await updateAssignmentStatus('asg-uuid-1')) === null);
}

/* ### endsection */

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
