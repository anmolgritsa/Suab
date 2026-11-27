/**
 * assignmentsApi.js — the Assignments API (Supabase edge function).
 *
 * Two calls share this client:
 *  - GET  fetchAssignments()   the worker's today assignment (machine, job,
 *                              raw materials, finished product) — called
 *                              right after a successful attendance check-in
 *                              and consumed by the Machine Allotment screen
 *                              and its two detail screens.
 *  - POST createAssignment()   the supervisor's assignment form (title,
 *                              machine, product type, raw materials,
 *                              finished products with dimensions) — the
 *                              "Assign Machine" screen's submit.
 *
 * Both read the same Supabase session the login and map gate use — no
 * separate auth flow. An expired token is refreshed once and the call
 * retried, mirroring utils/attendanceApi.js.
 */

import { refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
const ASSIGNMENTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/assignments`
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

/** Error codes the allotment screen maps to friendly, translated messages. */
export const ASSIGNMENTS_ERROR = {
  API: 'API', // any other API or network failure
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/** One GET to the assignments function with the worker's JWT. */
async function getAssignments(token) {
  try {
    return await fetch(ASSIGNMENTS_ENDPOINT, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/**
 * Fetch the worker's assignments. Resolves with the API's `data` array
 * (empty when there is no assignment); throws an Error with a `code` from
 * ASSIGNMENTS_ERROR so the screen can show the right message.
 */
export async function fetchAssignments() {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)

  let res = await getAssignments(auth.accessToken)
  if (res.status === 401) {
    await refreshAuth()
    res = await getAssignments(getSupabaseAuth()?.accessToken)
  }

  const data = await res.json().catch(() => null)
  if (!res.ok) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)
  return Array.isArray(data?.data) ? data.data : []
}

/** One POST to the assignments function with the supervisor's JWT. */
async function postAssignment(token, payload) {
  try {
    return await fetch(ASSIGNMENTS_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/**
 * Create an assignment from the supervisor's form. `payload` is the API's
 * assignment body (title, description, machine_number, product_type,
 * quantity_target, rate_per_unit, due_date, status, supervisor,
 * raw_materials[], finished_products[] with nested dimensions[]).
 * Resolves with the API's `data` record (null when the response has none);
 * throws an Error with a `code` from ASSIGNMENTS_ERROR so the screen can
 * show the right message.
 */
export async function createAssignment(payload) {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)

  let res = await postAssignment(auth.accessToken, payload)
  if (res.status === 401) {
    await refreshAuth()
    res = await postAssignment(getSupabaseAuth()?.accessToken, payload)
  }

  if (!res.ok) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)
  const data = await res.json().catch(() => null)
  return data?.data ?? null
}
