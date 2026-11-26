/**
 * assignmentsApi.js — the Assignments API (Supabase edge function).
 *
 * Called once right after a successful attendance check-in: the worker's
 * today assignment (machine, job, raw materials, finished product) comes
 * from here and feeds the Machine Allotment screen and its two detail
 * screens. Reads the same Supabase session the login and map gate use —
 * no separate auth flow. An expired token is refreshed once and the call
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
