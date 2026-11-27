/**
 * mapApi.js — the location gate (Supabase "map" edge function).
 *
 * Runs in exactly two situations (see App.jsx): right after a successful
 * labour login and whenever the app lock is unlocked. The worker's real GPS
 * fix (navigator.geolocation) is sent with their Supabase JWT and the
 * function answers with one of three statuses:
 *
 *   INSIDE_GEOFENCE     → continue to the check-in page
 *   OUTSIDE_GEOFENCE    → the "not at location" screen
 *   LOCATION_DISABLED   → the "enable location" screen
 */

import { getSupabaseAuth, saveSupabaseAuth } from './storage.js'

// Optional chaining keeps the module importable outside Vite (node tests),
// where import.meta.env is undefined; the Vite build always injects it.
const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY
const MAP_ENDPOINT = `${SUPABASE_URL}/functions/v1/map`
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

export const MAP_STATUS = {
  INSIDE: 'INSIDE_GEOFENCE',
  OUTSIDE: 'OUTSIDE_GEOFENCE',
  DISABLED: 'LOCATION_DISABLED',
}

/* ###section-coordinates### */
/** The device's current GPS fix; rejects when location is off/unavailable
    (permission denied, no provider, timeout — all mean "location off").
    Also reused by the attendance check-in (utils/attendanceApi.js). */
export function getCurrentCoordinates(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('unavailable'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }),
      (error) => reject(error),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    )
  })
}
/* ###endsection */

/* ###section-refresh### */
/** Trade the saved refresh token for a fresh JWT — access tokens expire
    after about an hour, and the lock can be opened long after the login.
    Also reused by the attendance check-in (utils/attendanceApi.js). */
export async function refreshAuth() {
  const auth = getSupabaseAuth()
  if (!auth?.refreshToken) throw new Error(GENERIC_ERROR_MESSAGE)
  let res
  try {
    res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: auth.refreshToken }),
    })
  } catch {
    throw new Error(GENERIC_ERROR_MESSAGE)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.access_token) throw new Error(GENERIC_ERROR_MESSAGE)
  saveSupabaseAuth({
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? auth.refreshToken,
    expiresAt: data.expires_at ?? null,
  })
}
/* ###endsection */

/* ###section-check### */
/** One POST to the map function with the worker's JWT. */
async function postMap(payload, token) {
  try {
    return await fetch(MAP_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw new Error(GENERIC_ERROR_MESSAGE)
  }
}

/** Ask the map function for the verdict; returns one of MAP_STATUS.
    An expired JWT is refreshed once and the check retried. */
async function checkLocation(payload) {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw new Error(GENERIC_ERROR_MESSAGE)
  let res = await postMap(payload, auth.accessToken)
  if (res.status === 401) {
    await refreshAuth()
    res = await postMap(payload, getSupabaseAuth()?.accessToken)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !Object.values(MAP_STATUS).includes(data?.status)) {
    throw new Error(GENERIC_ERROR_MESSAGE)
  }
  return data.status
}

/**
 * One full location validation: read the GPS fix ({ isLocationEnabled:
 * false } when the fix is unavailable) and return the map function's
 * verdict. Every caller — the login gate and both retry screens — goes
 * through this so the request shape stays identical.
 */
export async function runLocationCheck() {
  let payload
  try {
    payload = { isLocationEnabled: true, ...(await getCurrentCoordinates()) }
  } catch {
    payload = { isLocationEnabled: false }
  }
  return checkLocation(payload)
}
/* ###endsection */
