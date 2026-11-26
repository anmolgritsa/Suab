/**
 * attendanceApi.js — the attendance check-in (Supabase edge function).
 *
 * Called by the Check In button on the attendance screen: reads the device's
 * real GPS fix and POSTs it with the worker's Supabase JWT (the same session
 * the login and map gate use — no separate auth flow). An expired token is
 * refreshed once and the call retried, mirroring utils/mapApi.js.
 */

import { getCurrentCoordinates, refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
const CHECK_IN_ENDPOINT = `${SUPABASE_URL}/functions/v1/attendance/check-in`
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

/** Error codes the attendance screen maps to friendly, translated messages. */
export const CHECK_IN_ERROR = {
  LOCATION: 'LOCATION_UNAVAILABLE', // GPS off / permission denied
  GEOFENCE: 'OUTSIDE_GEOFENCE', // the API rejected the fix (403)
  API: 'API', // any other API or network failure
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/** One POST to the check-in function with the worker's JWT. */
async function postCheckIn(payload, token) {
  try {
    return await fetch(CHECK_IN_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw fail(CHECK_IN_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
}

/**
 * Check the worker in with their real GPS coordinates. Resolves with the
 * API's record ({ check_in, ... }); throws an Error with a `code` from
 * CHECK_IN_ERROR so the screen can show the right message.
 */
export async function checkIn() {
  let coordinates
  try {
    coordinates = await getCurrentCoordinates()
  } catch {
    throw fail(CHECK_IN_ERROR.LOCATION, 'Location unavailable')
  }

  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw fail(CHECK_IN_ERROR.API, GENERIC_ERROR_MESSAGE)

  let res = await postCheckIn(coordinates, auth.accessToken)
  if (res.status === 401) {
    await refreshAuth()
    res = await postCheckIn(coordinates, getSupabaseAuth()?.accessToken)
  }

  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 403) throw fail(CHECK_IN_ERROR.GEOFENCE, 'Outside geofence')
    throw fail(CHECK_IN_ERROR.API, GENERIC_ERROR_MESSAGE)
  }
  return data?.data ?? null
}
