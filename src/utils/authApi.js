/**
 * authApi.js — Supabase login: mobile number + Employee ID.
 *
 * Credentials and keys come from .env (Vite: import.meta.env.VITE_*).
 * The primary attempt sends the requested "email field" format — the mobile
 * number verbatim in the `email` field and the Employee ID as the `password`
 * (e.g. {"email":"9812345678","password":"SUB001"}). Auth users registered
 * as PHONE users (the current roster) reject that grant, so the same
 * credentials are retried once as the phone grant (E.164 `phone` field).
 * The session (JWT) returned by a successful login is persisted so later
 * API calls — the map location check that also runs after an app-lock
 * unlock, long after the login itself — can authenticate (utils/mapApi.js).
 */

import { saveSupabaseAuth } from './storage.js'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

const INVALID_CREDENTIALS_MESSAGE =
  'Invalid mobile number or Employee ID — check your supervisor-issued credentials'
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

// Supabase expects E.164 format: strip any leading +91/91/0, then prepend +91.
function normalizePhone(phone) {
  return `+91${String(phone).replace(/^(\+?91|0)/, '')}`
}

const TOKEN_URL = `${SUPABASE_URL}/auth/v1/token?grant_type=password`

/** POST the password grant once; resolves { ok, data } (data = parsed JSON). */
async function requestToken(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  return { ok: res.ok, data }
}

/** True when the grant came back "invalid credentials" (wrong user/password). */
function rejectedCredentials(result) {
  const d = result.data ?? {}
  const reason = `${d.error ?? ''} ${d.error_code ?? ''} ${d.msg ?? ''} ${d.error_description ?? ''}`
  return !result.ok && /invalid.*credential|invalid_grant/i.test(reason)
}

/**
 * POST {SUPABASE_URL}/auth/v1/token?grant_type=password
 *
 * Attempt 1 — the requested email-field format: the mobile number verbatim
 * in the `email` field, the Employee ID as the `password`
 * ({"email":"9812345678","password":"SUB001"}).
 * Attempt 2 — only when attempt 1 is rejected as invalid credentials: the
 * same credentials as the phone grant (E.164 `phone` field), which is what
 * phone-registered auth users validate against.
 *
 * Resolves with the session data on success; throws an Error with a
 * user-friendly message on invalid credentials, API errors or network
 * failures.
 */
export async function loginWithPhone(phone, password) {
  let result
  try {
    result = await requestToken({ email: phone, password })
    if (rejectedCredentials(result)) {
      result = await requestToken({ phone: normalizePhone(phone), password })
    }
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
  // can authenticate as this worker after login and app-lock unlocks.
  saveSupabaseAuth({
    accessToken: result.data?.access_token ?? null,
    refreshToken: result.data?.refresh_token ?? null,
    expiresAt: result.data?.expires_at ?? null,
  })

  return result.data
}
