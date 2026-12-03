/**
 * supervisorApi.js — the Supervisor edge-function client (Supabase).
 *
 * Four GETs and one POST, one shared auth flow:
 *  - fetchLabourersCheckIn(dateKey)  the attendance sheet — every labourer's
 *                                    record for that day (labour_name,
 *                                    employee_code, phone, check_in,
 *                                    check_out, status…) plus the summary
 *                                    stat chips; used by the Supervisor
 *                                    Attendance screen (date omitted →
 *                                    today) and by the Assign Machine
 *                                    screen (today's roster)
 *  - fetchFinishedProducts(limit)    the finished-product catalogue — every
 *                                    product with its dimensions[] and the
 *                                    raw_materials[] it runs on; feeds the
 *                                    Assign Machine screen's product and
 *                                    raw-material dropdowns and auto-fill
 *  - createSupervisorAssignment(payload)
 *                                    the "Assign Machine" submit — POSTs
 *                                    the work assignment (labour_id,
 *                                    machine, job details, raw materials,
 *                                    finished products with dimensions)
 *                                    to /supervisor/assignments
 *  - fetchWorkHistory()              every labourer's submitted work record
 *                                    (labour, assignment, successful/
 *                                    rejected/reusable counts, notes,
 *                                    attachment, submitted_at); feeds the
 *                                    supervisor Reports screen
 *  - fetchEmergencyAlerts()          every labourer's emergency (SOS) alert
 *                                    (emergency_type, status, coordinates,
 *                                    labour identity, current assignment);
 *                                    feeds the supervisor SOS screen
 *
 * All calls read the same Supabase session the login and map gate use — no
 * separate auth flow and no hardcoded token: the Bearer JWT is read from
 * the saved session at request time, refreshed up front when it has
 * expired (and again on a 401), and every GET also carries the Supabase
 * `apikey` header. With no valid token the call fails before anything is
 * sent. Mirrors utils/assignmentsApi.js.
 */

import { refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

// Optional chaining keeps the module importable outside Vite (node tests),
// where import.meta.env is undefined; the Vite build always injects it.
const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY
const CHECKINS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/labourers-checkin`
const FINISHED_PRODUCTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/finished-products`
const ASSIGNMENTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/assignments`
const WORK_HISTORY_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/work-history`
const EMERGENCY_ALERTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/emergency-alerts`
const ALERTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/alerts`
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

/** Error codes the supervisor screens map to friendly, translated messages. */
export const SUPERVISOR_ERROR = {
  API: 'API', // any other API or network failure
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/** One GET to a supervisor edge function — the supervisor's current JWT as
 *  the Bearer token plus the Supabase `apikey` header (the publishable anon
 *  key, the same header utils/mapApi.js sends). */
async function getFromEndpoint(endpoint, token, query = '') {
  try {
    return await fetch(`${endpoint}${query}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
    })
  } catch {
    throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/** One POST to a supervisor edge function with the supervisor's JWT. */
async function postToEndpoint(endpoint, token, payload) {
  try {
    return await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/** The access token for THIS request, read fresh from the saved Supabase
 *  session (never hardcoded or cached across calls). When the saved token
 *  has already expired it is refreshed up front, so the request never goes
 *  out with a stale JWT; when no valid token can be obtained the error is
 *  thrown BEFORE anything is sent. A missing/unparsable expiry is treated
 *  as "unknown" — the saved token is sent and the 401 flow below refreshes. */
async function currentAccessToken() {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)

  const expiresAt = Number(auth.expiresAt) // Supabase stamps it in seconds
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return auth.accessToken
  if (expiresAt * 1000 > Date.now()) return auth.accessToken

  await refreshAuth()
  const fresh = getSupabaseAuth()
  if (!fresh?.accessToken) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  return fresh.accessToken
}

/** Shared flow: resolve the current token → fetch → on 401 refresh the
 * session once → retry. Resolves with the parsed body (the caller picks
 * apart data/summary). */
async function fetchSupervisorData(endpoint, query = '') {
  const token = await currentAccessToken()

  let res = await getFromEndpoint(endpoint, token, query)
  if (res.status === 401) {
    await refreshAuth()
    const fresh = getSupabaseAuth()
    if (!fresh?.accessToken) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
    res = await getFromEndpoint(endpoint, fresh.accessToken, query)
  }

  const data = await res.json().catch(() => null)
  if (!res.ok) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  return data
}

/**
 * The finished-product catalogue. Resolves with the API's `data` array —
 * each record: { id, product_name, grade, quantity_target, quantity_unit,
 * created_at, raw_materials[], dimensions[] }. `limit` caps the page (the
 * assign screen asks for the API's full practical page of 200).
 */
export async function fetchFinishedProducts(limit = 200) {
  const data = await fetchSupervisorData(FINISHED_PRODUCTS_ENDPOINT, `?limit=${limit}`)
  return Array.isArray(data?.data) ? data.data : []
}

/**
 * The attendance sheet for one day — `dateKey` in 'YYYY-MM-DD' (the date
 * strip's selected day), or null/omitted for today. Resolves with
 *   { labourers: [<raw API records>],
 *     summary: { total, present, absent } | null }
 * where `summary` is null when the API sent none (the screen then counts
 * the rows itself). Throws an Error with a `code` from SUPERVISOR_ERROR so
 * the screens can show the right message.
 */
export async function fetchLabourersCheckIn(dateKey = null) {
  const query = dateKey ? `?date=${encodeURIComponent(dateKey)}` : ''
  const data = await fetchSupervisorData(CHECKINS_ENDPOINT, query)

  const labourers = Array.isArray(data?.data) ? data.data : []
  const raw = data?.summary
  const summary =
    raw && typeof raw === 'object'
      ? {
          total: Number(raw.total_labourers) || 0,
          present: Number(raw.checked_in) || 0,
          absent: Number(raw.not_checked_in) || 0,
        }
      : null
  return { labourers, summary }
}

/**
 * Every labourer's submitted work history — the supervisor Reports screen.
 * Resolves with the API's `data` array — each record:
 *   { id, labour: { id, name, employee_code },
 *     assignment: { id, title, machine_number, product_type,
 *                   quantity_target, status },
 *     quantity_successful, quantity_rejected, quantity_reusable,
 *     attachment_url, notes, submitted_at }
 * Throws an Error with a `code` from SUPERVISOR_ERROR so the screen can
 * show the right message.
 */
export async function fetchWorkHistory() {
  const data = await fetchSupervisorData(WORK_HISTORY_ENDPOINT)
  return Array.isArray(data?.data) ? data.data : []
}

/**
 * Every labourer's emergency (SOS) alert — the supervisor SOS screen.
 * Resolves with the API's `data` array — each record:
 *   { id, emergency_type ('accident'|'medical'|'fire'|'other'), latitude,
 *     longitude, status ('active'|'acknowledged'|'resolved'),
 *     acknowledged_at, resolved_at, created_at,
 *     labour_name, employee_code, phone,
 *     current_assignment: { title, machine_number, … } | null }
 * Throws an Error with a `code` from SUPERVISOR_ERROR so the screen can
 * show the right message.
 */
export async function fetchEmergencyAlerts() {
  const data = await fetchSupervisorData(EMERGENCY_ALERTS_ENDPOINT)
  return Array.isArray(data?.data) ? data.data : []
}

/**
 * The supervisor's alerts feed — the Alerts screen's "Alerts" section
 * (rendered under the emergency/SOS section). Resolves with the API's
 * `data` array; the records' exact shape is mapped defensively by
 * utils/supervisorAlertRows.js (id, title/type, message/body,
 * created_at/timestamp, read status). Throws an Error with a `code` from
 * SUPERVISOR_ERROR so the screen can show the right message.
 */
export async function fetchSupervisorAlerts() {
  const data = await fetchSupervisorData(ALERTS_ENDPOINT)
  return Array.isArray(data?.data) ? data.data : []
}

/**
 * Create a work assignment from the supervisor's "Assign Machine" form —
 * the screen's confirm step. `payload` is the API's assignment body
 * (labour_id, title, description, machine_number, product_type,
 * quantity_target, rate_per_unit, due_date, status, supervisor,
 * raw_materials[], finished_products[] with nested dimensions[]).
 * Resolves with the API's `data` record (null when the response has none);
 * throws an Error with a `code` from SUPERVISOR_ERROR so the screen can
 * show the right message.
 */
export async function createSupervisorAssignment(payload) {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)

  let res = await postToEndpoint(ASSIGNMENTS_ENDPOINT, auth.accessToken, payload)
  if (res.status === 401) {
    await refreshAuth()
    res = await postToEndpoint(ASSIGNMENTS_ENDPOINT, getSupabaseAuth()?.accessToken, payload)
  }

  if (!res.ok) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  const data = await res.json().catch(() => null)
  return data?.data ?? null
}
