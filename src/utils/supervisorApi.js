/**
 * supervisorApi.js — the Supervisor edge-function client (Supabase).
 *
 * Two GETs, one shared auth flow:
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
 *
 * All calls read the same Supabase session the login and map gate use — no
 * separate auth flow. An expired token is refreshed once and the call
 * retried, mirroring utils/assignmentsApi.js.
 */

import { refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

// Optional chaining keeps the module importable outside Vite (node tests),
// where import.meta.env is undefined; the Vite build always injects it.
const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const CHECKINS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/labourers-checkin`
const FINISHED_PRODUCTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/supervisor/finished-products`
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

/** One GET to a supervisor edge function with the supervisor's JWT. */
async function getFromEndpoint(endpoint, token, query = '') {
  try {
    return await fetch(`${endpoint}${query}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/** Shared flow: fetch → on 401 refresh the session once → retry. Resolves
 * with the parsed body (the caller picks apart data/summary). */
async function fetchSupervisorData(endpoint, query = '') {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(SUPERVISOR_ERROR.API, GENERIC_ERROR_MESSAGE)

  let res = await getFromEndpoint(endpoint, auth.accessToken, query)
  if (res.status === 401) {
    await refreshAuth()
    res = await getFromEndpoint(endpoint, getSupabaseAuth()?.accessToken, query)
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
