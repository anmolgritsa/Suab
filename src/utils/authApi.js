/**
 * authApi.js — Supabase login: mobile number + Employee ID.
 *
 * The credentials typed on the LoginScreen are POSTed to the project's
 * `auth` edge function, which verifies them against the Supabase auth
 * users (phone provider) and answers with the worker's session:
 *
 *   POST {VITE_SUPABASE_URL}/functions/v1/auth
 *   apikey: <VITE_SUPABASE_ANON_KEY>   (from .env — never hardcoded)
 *   { "phone": "<mobile number>", "password": "<Employee ID>" }
 *
 * A successful response is a Supabase session (access_token, refresh_token,
 * expires_at, user…). The tokens are persisted (utils/storage.js
 * saveSupabaseAuth) so later API calls — the map location check that also
 * runs after an app-lock unlock, long after the login itself — can
 * authenticate (utils/mapApi.js and every other edge-function client).
 *
 * Invalid credentials (401 / error_code "invalid_credentials") surface as a
 * friendly message on the login form; every other failure (network error,
 * 5xx, malformed response) surfaces as a generic retry message.
 */

import { saveSupabaseAuth } from './storage.js'

// Optional chaining keeps the module importable outside Vite (node tests),
// where import.meta.env is undefined; the Vite build always injects it.
const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY

const INVALID_CREDENTIALS_MESSAGE =
  'Invalid mobile number or Employee ID — check your supervisor-issued credentials'
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

const AUTH_ENDPOINT = `${SUPABASE_URL}/functions/v1/auth`

/** True when the API rejected the credentials themselves (wrong user/password). */
function rejectedCredentials(result) {
  const d = result.data ?? {}
  const reason = `${d.error ?? ''} ${d.error_code ?? ''} ${d.msg ?? ''} ${d.error_description ?? ''}`
  return !result.ok && /invalid.*credential|invalid_grant/i.test(reason)
}

/**
 * POST {VITE_SUPABASE_URL}/functions/v1/auth with the mobile number and the
 * Employee ID exactly as entered on the login form. Resolves with the
 * session data on success; throws an Error with a user-friendly message on
 * invalid credentials, API errors or network failures.
 */
export async function loginWithPhone(phone, password) {
  let result
  try {
    const res = await fetch(AUTH_ENDPOINT, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ phone, password }),
    })
    result = { ok: res.ok, data: await res.json().catch(() => null) }
  } catch {
    throw new Error(GENERIC_ERROR_MESSAGE)
  }

  if (!result.ok) {
    if (rejectedCredentials(result)) {
      throw new Error(INVALID_CREDENTIALS_MESSAGE)
    }
    throw new Error(GENERIC_ERROR_MESSAGE)
  }

  // Keep the Supabase session so the map location check (utils/mapApi.js)
  // and every other edge-function client can authenticate as this worker
  // after login and app-lock unlocks.
  saveSupabaseAuth({
    accessToken: result.data?.access_token ?? null,
    refreshToken: result.data?.refresh_token ?? null,
    expiresAt: result.data?.expires_at ?? null,
  })

  return result.data
}
