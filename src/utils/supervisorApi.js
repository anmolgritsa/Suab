/**
 * supervisorApi.js — the supervisor's attendance sheet (Supabase edge
 * function).
 *
 * One call, made by the Supervisor Attendance screen whenever it opens and
 * whenever the chosen day changes:
 *
 *   GET {VITE_SUPABASE_URL}/functions/v1/supervisor/labourers-checkin
 *       ?date=YYYY-MM-DD            (omitted → today)
 *   Authorization: Bearer <supervisor access token>
 *
 * The response carries every labourer's record for that day (labour_name,
 * employee_code, phone, check_in, check_out, status…) plus a summary
 * ({ total_labourers, checked_in, not_checked_in }) that feeds the sheet's
 * "Total Present" / "Total Employees" stat chips. The supervisor's JWT is
 * the same session the login stores (utils/authApi.js); an expired token is
 * refreshed once and the call retried, mirroring utils/assignmentsApi.js.
 */

import { refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

// Optional chaining keeps the module importable outside Vite (node tests),
// where import.meta.env is undefined; the Vite build always injects it.
const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const CHECKINS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/labourers-checkin`
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

/** Error codes the attendance screen maps to friendly, translated messages. */
export const SUPERVISOR_ERROR = {
  API: 'API', // any other API or network failure
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/** One GET to the supervisor function with the supervisor's JWT. */
async function getCheckins(dateKey, token) {
  const url = dateKey
    ? `${CHECKINS_ENDPOINT}?date=${encodeURIComponent(dateKey)}`
    : CHECKINS_ENDPOINT
  try {
    return await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/**
 * Fetch the attendance sheet for one day — `dateKey` in 'YYYY-MM-DD' (the
 * date strip's selected day), or null/omitted for today. Resolves with
 *   { labourers: [<raw API records>],
 *     summary: { total, present, absent } | null }
 * where `summary` is null when the API sent none (the screen then counts
 * the rows itself). Throws an Error with a `code` from SUPERVISOR_ERROR so
 * the screen can show the right message.
 */
export async function fetchLabourersCheckIn(dateKey = null) {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)

  let res = await getCheckins(dateKey, auth.accessToken)
  if (res.status === 401) {
    await refreshAuth()
    res = await getCheckins(dateKey, getSupabaseAuth()?.accessToken)
  }

  const data = await res.json().catch(() => null)
  if (!res.ok) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)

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
