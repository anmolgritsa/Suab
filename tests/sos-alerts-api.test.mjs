/**
 * sos-alerts-api.test.mjs — regression test for the supervisor SOS screen's
 * "get emergency alert" data path (the blank-screen fix).
 *
 * Covered here:
 *   1. fetchEmergencyAlerts() — GET /supervisor/emergency-alerts with the
 *      saved Supabase JWT + apikey header; unwraps the response's `data`
 *      array; a non-array `data` → []; a 5xx / network failure → throws an
 *      Error with code SUPERVISOR_ERROR.API (the screen's error state).
 *   2. toRow() — one API record → the card row the screen renders (name,
 *      employee code, emergency type, machine, job title, map link, time,
 *      local day key, status); missing details → placeholders; a malformed
 *      record → null (skipped, never fatal).
 *   3. groupRows() — newest DATE first, within-date order preserved, an
 *      unparseable day falls into the trailing 'unknown' group.
 *   4. The full seam: API records → toRow → groupRows — the exact shape
 *      the screen's fetch effect feeds into state.
 *
 * Run with:  node tests/sos-alerts-api.test.mjs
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

// --- Mock fetch: every test installs its own responder.
let lastRequest = null;
function respondWith(responder) {
  globalThis.fetch = async (url, init = {}) => {
    lastRequest = { url: String(url), init };
    return responder();
  };
}

const { fetchEmergencyAlerts, SUPERVISOR_ERROR } = await import('../src/utils/supervisorApi.js');
const { saveSupabaseAuth } = await import('../src/utils/storage.js');
const { groupRows, toRow, TYPE_KEYS } = await import('../src/utils/sosAlertRows.js');

// A valid, unexpired session so no refresh is attempted.
saveSupabaseAuth({
  accessToken: 'test-jwt',
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
});

// The API's local-day key is timezone-dependent — compute the expectation
// with the same local-day rule (never a fixed UTC date).
function localDayKey(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const SAMPLE_RECORDS = [
  {
    id: 'a1',
    emergency_type: 'accident',
    latitude: 28.6139,
    longitude: 77.209,
    status: 'active',
    created_at: '2026-11-30T10:15:00.000Z',
    labour_name: 'Ramesh Kumar',
    employee_code: 'SUAB-1024',
    phone: '9876543210',
    current_assignment: { title: 'Tile pressing', machine_number: 'M-04' },
  },
  {
    id: 'a2',
    emergency_type: 'medical',
    status: 'acknowledged',
    created_at: '2026-11-29T06:00:00.000Z',
    labour_name: 'Amit Sharma',
    employee_code: 'SUAB-1025',
    current_assignment: null,
  },
];

console.log('# SOS screen — get emergency alerts data path');

/* ### section-api */
// 1) Success — the response's `data` array is unwrapped and returned; the
//    request carries the supervisor's Bearer JWT + the Supabase apikey.
{
  respondWith(() => ({
    ok: true,
    status: 200,
    json: async () => ({ data: SAMPLE_RECORDS }),
  }));
  const alerts = await fetchEmergencyAlerts();
  ok('api: resolves with the response data array', JSON.stringify(alerts) === JSON.stringify(SAMPLE_RECORDS));
  ok('api: hits the emergency-alerts endpoint', lastRequest.url.endsWith('/functions/v1/supervisor/emergency-alerts'), lastRequest.url);
  ok('api: sends the Bearer JWT', lastRequest.init.headers.Authorization === 'Bearer test-jwt');
  ok('api: sends the Supabase apikey header', 'apikey' in lastRequest.init.headers);
}

// 2) A non-array `data` (error envelope, null…) → empty array, not a crash.
{
  respondWith(() => ({ ok: true, status: 200, json: async () => ({ data: null }) }));
  ok('api: non-array data → []', JSON.stringify(await fetchEmergencyAlerts()) === '[]');
  respondWith(() => ({ ok: true, status: 200, json: async () => ({}) }));
  ok('api: missing data → []', JSON.stringify(await fetchEmergencyAlerts()) === '[]');
}

// 3) Failures throw an Error with code SUPERVISOR_ERROR.API — the screen's
//    error state (message + retry), never a silent blank.
{
  respondWith(() => ({ ok: false, status: 500, json: async () => null }));
  let err = null;
  try { await fetchEmergencyAlerts(); } catch (e) { err = e; }
  ok('api: 500 → throws code API', err?.code === SUPERVISOR_ERROR.API, String(err));

  respondWith(() => { throw new Error('network down'); });
  err = null;
  try { await fetchEmergencyAlerts(); } catch (e) { err = e; }
  ok('api: network failure → throws code API', err?.code === SUPERVISOR_ERROR.API, String(err));

  respondWith(() => ({ ok: true, status: 200, json: async () => { throw new Error('bad json'); } }));
  ok('api: unparsable body → [] (graceful)', JSON.stringify(await fetchEmergencyAlerts()) === '[]');
}

/* ### section-rows */
// 4) toRow — one API record → the card row the screen renders.
{
  const row = toRow(SAMPLE_RECORDS[0], 0);
  ok('row: id carried', row.id === 'a1');
  ok('row: labour name + employee code', row.name === 'Ramesh Kumar' && row.code === 'SUAB-1024');
  ok('row: emergency type mapped', row.emergencyType === 'accident' && TYPE_KEYS[row.emergencyType] === 'sosTypeAccident');
  ok('row: machine number + job title from current_assignment', row.machineNumber === 'M-04' && row.jobTitle === 'Tile pressing');
  ok('row: map link from the coordinates', row.mapUrl === 'https://www.google.com/maps?q=28.6139,77.209');
  ok('row: local day key of created_at', row.dateKey === localDayKey('2026-11-30T10:15:00.000Z'));
  ok('row: display time derived', typeof row.at === 'string' && row.at.length > 0);
  ok('row: status carried', row.status === 'active');
  ok('row: avatar color cycled', row.color === 'coral');
}

// 5) toRow — a record missing its details still renders with placeholders.
{
  const row = toRow({ id: 'a3' }, 1);
  ok('row: minimal record → name placeholder', row.name === '—' && row.code === '');
  ok('row: minimal record → type falls back to other', row.emergencyType === 'other' && TYPE_KEYS[row.emergencyType] === 'sosTypeOther');
  ok('row: minimal record → no machine/job/map', row.machineNumber === null && row.jobTitle === null && row.mapUrl === null);
  ok('row: minimal record → status defaults active', row.status === 'active');
  ok('row: minimal record → unknown day group', row.dateKey === null);
}

// 6) toRow — malformed records are skipped (null), never fatal.
{
  ok('row: null record → null', toRow(null, 0) === null);
  ok('row: number record → null', toRow(42, 0) === null);
  ok('row: string record → null', toRow('x', 0) === null);
}

// 7) groupRows — newest DATE first; within a date the caller's order is
//    preserved (the API sends newest-first); unparseable days trail last.
{
  const rows = [
    { id: 'c', dateKey: '2026-11-30' },
    { id: 'b', dateKey: '2026-11-30' },
    { id: 'a', dateKey: '2026-11-28' },
    { id: 'z', dateKey: null }, // unparseable created_at → 'unknown'
  ];
  const groups = groupRows(rows);
  ok('groups: newest date first', groups[0].dateKey === '2026-11-30' && groups[1].dateKey === '2026-11-28');
  ok('groups: within-date order preserved', groups[0].rows.map((r) => r.id).join(',') === 'c,b');
  ok('groups: unparseable day trails as unknown', groups[2].dateKey === 'unknown' && groups[2].rows[0].id === 'z');
  ok('groups: non-array input → []', groupRows(null).length === 0 && groupRows(undefined).length === 0);
}

/* ### section-seam */
// 8) The full seam the screen's fetch effect runs: API records → toRow →
//    filter(Boolean) → groupRows → the state the JSX renders.
{
  respondWith(() => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: [...SAMPLE_RECORDS, null, 42], // malformed rows mixed in
    }),
  }));
  const records = await fetchEmergencyAlerts();
  const rows = (Array.isArray(records) ? records : []).map(toRow).filter(Boolean);
  const groups = groupRows(rows);

  ok('seam: malformed records skipped', rows.length === 2);
  ok('seam: two date groups, newest first', groups.length === 2 && groups[0].dateKey === localDayKey('2026-11-30T10:15:00.000Z'));
  ok('seam: group 1 renders the accident card fields', groups[0].rows[0].name === 'Ramesh Kumar' && groups[0].rows[0].machineNumber === 'M-04');
  ok('seam: group 2 renders the medical card fields', groups[1].rows[0].name === 'Amit Sharma' && groups[1].rows[0].status === 'acknowledged' && groups[1].rows[0].mapUrl === null);
}


console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
