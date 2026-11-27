/**
 * login-auth.test.mjs — node-based check of the login/auth seam.
 *
 * Authentication lives in the Supabase auth API (utils/authApi.js); the
 * local data layer only routes by role. This test covers:
 *   1. seed shape — 11 accounts (LAB001–LAB010 + SUP001) whose credentials
 *      carry ONLY the Employee ID (no mobile/pin — auth is Supabase's job);
 *   2. loginWithPhone() — POSTs { phone, password } to
 *      {VITE_SUPABASE_URL}/functions/v1/auth with the apikey header,
 *      persists the session tokens on success, and maps a 401
 *      invalid_credentials response to the friendly login-form message
 *      while network/5xx failures map to the generic retry message;
 *   3. a structurally valid document whose users collection is EMPTY must
 *      be repaired by migrateDb/ensureSeededUsers (roster guard);
 *   4. role routing — getRoleForEmployeeId('SUP001') → 'supervisor',
 *      every LAB id → 'labour', unknown id → 'labour' fallback;
 *   5. getDb() end-to-end on a localStorage stub: a stored userless
 *      document comes back with the full roster (the browser-side repair).
 *
 * Run with:  node tests/login-auth.test.mjs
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

// --- fetch stub: the auth API is the only network call under test.
let fetchCalls = [];
let fetchResponse = null; // { ok, status, json } or { reject: Error }
globalThis.fetch = async (url, options) => {
  fetchCalls.push({ url, options });
  if (fetchResponse?.reject) throw fetchResponse.reject;
  return {
    ok: fetchResponse?.ok ?? false,
    status: fetchResponse?.status ?? 500,
    json: async () => fetchResponse?.json ?? null,
  };
};

const dbCore = await import('../src/data/dbCore.js');
const db = await import('../src/data/db.js');
const { getRoleForEmployeeId } = await import('../src/utils/validation.js');
const { getSupabaseAuth, todayKey } = await import('../src/utils/storage.js');
const { loginWithPhone } = await import('../src/utils/authApi.js');

console.log('# login/auth seam test');

// 1) Seed shape — credentials carry only the Employee ID.
{
  const seeded = dbCore.seedDb();
  const users = seeded.collections.users;
  ok('seed has 11 accounts', users.length === 11, String(users.length));
  const sup = users.find((u) => u.credentials.employeeId === 'SUP001');
  ok('SUP001 exists', Boolean(sup));
  ok('SUP001 is Sandeep Malhotra, role supervisor',
    sup?.name === 'Sandeep Malhotra' && sup?.role === 'supervisor');
  ok('SUP001 credentials carry only the Employee ID',
    sup && 'employeeId' in sup.credentials
      && !('mobile' in sup.credentials) && !('pin' in sup.credentials));
  const lab1 = users.find((u) => u.credentials.employeeId === 'LAB001');
  ok('LAB001 exists (Ramesh Kumar, labour)',
    lab1?.name === 'Ramesh Kumar' && lab1?.role === 'labour');
  ok('LAB001 credentials carry only the Employee ID',
    lab1 && 'employeeId' in lab1.credentials
      && !('mobile' in lab1.credentials) && !('pin' in lab1.credentials));
  const labIds = users
    .filter((u) => u.role === 'labour')
    .map((u) => u.credentials.employeeId);
  ok('labour roster is LAB001..LAB010',
    labIds.length === 10 && labIds[0] === 'LAB001' && labIds[9] === 'LAB010');
  ok('no seeded account stores a mobile or pin',
    users.every((u) => !('mobile' in u.credentials) && !('pin' in u.credentials)));
}

// 2) loginWithPhone — request shape + success persistence.
{
  store.clear();
  fetchCalls = [];
  fetchResponse = {
    ok: true,
    status: 200,
    json: {
      access_token: 'at-123',
      refresh_token: 'rt-456',
      expires_at: 1900000000,
      user: { id: 'u-1', phone: '+919876543210' },
    },
  };
  const session = await loginWithPhone('9876543210', 'SUAB-1024');
  ok('login resolves with the session body',
    session?.access_token === 'at-123' && session?.user?.id === 'u-1');
  ok('exactly one fetch call', fetchCalls.length === 1, String(fetchCalls.length));
  const call = fetchCalls[0];
  ok('POSTs to the /functions/v1/auth endpoint',
    String(call.url).endsWith('/functions/v1/auth'), String(call.url));
  ok('method is POST', call.options?.method === 'POST');
  ok('Content-Type is application/json',
    call.options?.headers?.['Content-Type'] === 'application/json');
  ok('apikey header is present', 'apikey' in (call.options?.headers ?? {}));
  const body = JSON.parse(call.options?.body ?? '{}');
  ok('body sends phone + password (Employee ID)',
    body.phone === '9876543210' && body.password === 'SUAB-1024',
    JSON.stringify(body));
  const saved = JSON.parse(store.get('suab.supabaseAuth') ?? 'null');
  ok('session tokens persisted (suab.supabaseAuth)',
    saved?.accessToken === 'at-123' && saved?.refreshToken === 'rt-456'
      && saved?.expiresAt === 1900000000,
    JSON.stringify(saved));
  ok('getSupabaseAuth() reads the persisted session back',
    getSupabaseAuth()?.accessToken === 'at-123');
}

// 3) loginWithPhone — invalid credentials vs other failures.
{
  store.clear();
  fetchCalls = [];
  fetchResponse = {
    ok: false,
    status: 401,
    json: { error: 'invalid_credentials', msg: 'Invalid login credentials' },
  };
  let msg = '';
  try { await loginWithPhone('9876543210', 'WRONG-ID'); }
  catch (err) { msg = err?.message ?? ''; }
  ok('401 invalid_credentials → friendly message',
    msg.includes('Invalid mobile number or Employee ID'), msg);
  ok('no tokens persisted on a failed login',
    store.get('suab.supabaseAuth') == null, String(store.get('suab.supabaseAuth')));

  fetchResponse = { ok: false, status: 500, json: { error: 'server_error' } };
  msg = '';
  try { await loginWithPhone('9876543210', 'SUAB-1024'); }
  catch (err) { msg = err?.message ?? ''; }
  ok('5xx → generic retry message', msg.includes('Something went wrong'), msg);

  fetchResponse = { reject: new Error('network down') };
  msg = '';
  try { await loginWithPhone('9876543210', 'SUAB-1024'); }
  catch (err) { msg = err?.message ?? ''; }
  ok('network failure → generic retry message',
    msg.includes('Something went wrong'), msg);

  fetchResponse = null;
}

// 4) THE ROSTER GUARD: a valid document with an EMPTY users collection.
{
  const broken = {
    version: 3,
    collections: { users: [], attendance: [], updates: [], requests: [] },
  };
  const healed = dbCore.ensureSeededUsers(dbCore.migrateDb(broken));
  ok('userless document repaired to 11 accounts',
    healed.collections.users.length === 11, String(healed.collections.users.length));
  ok('repaired roster still routes SUP001 → supervisor',
    healed.collections.users.find((u) => u.credentials.employeeId === 'SUP001')?.role
      === 'supervisor');
  ok('repaired roster keeps LAB001..LAB010',
    healed.collections.users.filter((u) => u.role === 'labour').length === 10);

  // A healthy document must pass through untouched (no duplicates).
  const healthy = dbCore.seedDb();
  const untouched = dbCore.ensureSeededUsers(dbCore.migrateDb(healthy));
  ok('healthy document untouched (still 11, same objects)',
    untouched.collections.users.length === 11
      && untouched.collections.users === healthy.collections.users);

  // Missing users array entirely (undefined) is repaired too.
  const noUsersKey = { version: 3, collections: { attendance: [], updates: [], requests: [] } };
  ok('missing users array repaired',
    dbCore.ensureSeededUsers(dbCore.migrateDb(noUsersKey)).collections.users.length === 11);
}

// 5) Role routing (validation.js) — the redirect decision.
{
  ok("getRoleForEmployeeId('SUP001') === 'supervisor'",
    getRoleForEmployeeId('SUP001') === 'supervisor');
  ok("getRoleForEmployeeId('LAB001') === 'labour'",
    getRoleForEmployeeId('LAB001') === 'labour');
  ok("getRoleForEmployeeId('LAB010') === 'labour'",
    getRoleForEmployeeId('LAB010') === 'labour');
  ok('unknown id falls back to labour (never crashes)',
    getRoleForEmployeeId('NOPE-404') === 'labour');
  ok('null id falls back to labour', getRoleForEmployeeId(null) === 'labour');
}

// 6) getDb() end-to-end on the stub: a STORED userless document is healed
//    on read — the exact browser-side path that keeps the roster healthy.
{
  store.clear();
  store.set('suab.db', JSON.stringify({
    version: 3,
    collections: { users: [], attendance: [], updates: [], requests: [] },
  }));
  const users = db.getUsers();
  ok('getDb() heals a stored userless document (11 users)',
    users.length === 11, String(users.length));
  ok('healed roster routes SUP001 → supervisor',
    getRoleForEmployeeId('SUP001') === 'supervisor');
  ok('healed roster routes LAB001 → labour',
    getRoleForEmployeeId('LAB001') === 'labour');
  // The healed document is also written back so the next read is clean.
  ok('healed document persisted back to storage',
    JSON.parse(store.get('suab.db') ?? '{}')?.collections?.users?.length === 11);
}

// 7) Regression: unrelated collections survive the repair untouched.
{
  store.clear();
  const seeded = dbCore.seedDb();
  seeded.collections.updates.push({
    id: 'upd-x', labourId: 'LAB001', labourName: 'Ramesh Kumar',
    type: 'work-activity', details: 'd', media: [], date: '2026-11-10',
    status: 'new', createdAt: '2026-11-10T08:00:00.000Z', updatedAt: '2026-11-10T08:00:00.000Z',
  });
  seeded.collections.attendance.push({
    id: `att-LAB001-${todayKey()}-current`, userId: 'usr-001', employeeId: 'LAB001',
    name: 'Ramesh Kumar', date: todayKey(), shift: 'current',
    checkInAt: '2026-11-10T06:00:00.000Z', status: 'present',
  });
  store.set('suab.db', JSON.stringify(seeded));
  ok('existing updates survive a healthy read',
    db.getUpdates().length === 1 && db.getUpdates()[0].id === 'upd-x');
  ok('existing attendance survives a healthy read',
    db.getAttendanceFor('LAB001')?.employeeId === 'LAB001');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
