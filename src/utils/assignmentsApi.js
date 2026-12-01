/**
 * assignmentsApi.js — the Assignments API (Supabase edge function).
 *
 * Three calls share this client:
 *  - GET  fetchAssignments()   the worker's today assignment (machine, job,
 *                              raw materials, finished product) — called
 *                              right after a successful attendance check-in
 *                              and consumed by the Machine Allotment screen
 *                              and its two detail screens.
 *  - POST createAssignment()   the supervisor's assignment form (title,
 *                              machine, product type, raw materials,
 *                              finished products with dimensions) — the
 *                              "Assign Machine" screen's submit.
 *  - PATCH updateAssignmentStatus()  move an assignment along its lifecycle
 *                              (pending → in_progress) — the Machine
 *                              Allotment screen's Next, i.e. the moment the
 *                              worker accepts the supervisor's assignment.
 *
 * All read the same Supabase session the login and map gate use — no
 * separate auth flow. An expired token is refreshed once and the call
 * retried, mirroring utils/attendanceApi.js.
 */

import { refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

// Optional chaining keeps the module importable outside Vite (node tests),
// where import.meta.env is undefined; the Vite build always injects it.
const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const ASSIGNMENTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/assignments`
const ASSIGNMENTS_STATUS_ENDPOINT = `${SUPABASE_URL}/functions/v1/assignments/status`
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

/** One PATCH to the assignments status function with the worker's JWT. */
async function patchAssignmentStatus(token, payload) {
  try {
    return await fetch(ASSIGNMENTS_STATUS_ENDPOINT, {
      method: 'PATCH',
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
 * Move an assignment along its lifecycle — the Machine Allotment screen's
 * Next, the moment the worker accepts the supervisor's assignment, flips
 * the status from 'pending' to 'in_progress'.
 *
 * `assignmentId` is the API record's uuid (work_assignment_id ?? id — the
 * same resolution submitWork uses in utils/workSubmissionApi.js); `status`
 * defaults to 'in_progress'. Resolves with the API's `data` record (null
 * when the response has none); throws an Error with a `code` from
 * ASSIGNMENTS_ERROR so the screen can show the right message. An expired
 * token is refreshed once and the PATCH retried, mirroring createAssignment.
 */
export async function updateAssignmentStatus(assignmentId, status = 'in_progress') {
  if (!assignmentId) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)

  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)

  const payload = { assignment_id: assignmentId, status }
  let res = await patchAssignmentStatus(auth.accessToken, payload)
  if (res.status === 401) {
    // A failed refresh becomes the same coded error (the doc contract
    // above) — the screen shows its message either way.
    try {
      await refreshAuth()
    } catch {
      throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)
    }
    res = await patchAssignmentStatus(getSupabaseAuth()?.accessToken, payload)
  }

  if (!res.ok) throw fail(ASSIGNMENTS_ERROR.API, GENERIC_ERROR_MESSAGE)
  const data = await res.json().catch(() => null)
  return data?.data ?? null
}
