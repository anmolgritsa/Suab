/**
 * authApi.js — Supabase phone + password login.
 *
 * Credentials and keys come from .env (Vite: import.meta.env.VITE_*).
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

/**
 * POST {SUPABASE_URL}/auth/v1/token?grant_type=password
 * Resolves with the session data on success; throws an Error with a
 * user-friendly message on invalid credentials, API errors or network
 * failures.
 */
export async function loginWithPhone(phone, password) {
  let res
  try {
    res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ phone: normalizePhone(phone), password }),
    })
  } catch {
    throw new Error(GENERIC_ERROR_MESSAGE)
  }

  const data = await res.json().catch(() => null)

  if (!res.ok) {
    const reason = `${data?.error ?? ''} ${data?.error_code ?? ''} ${data?.msg ?? ''} ${data?.error_description ?? ''}`
    if (/invalid.*credential|invalid_grant/i.test(reason)) {
      throw new Error(INVALID_CREDENTIALS_MESSAGE)
    }
    throw new Error(GENERIC_ERROR_MESSAGE)
  }

  // Keep the Supabase session so the map location check (utils/mapApi.js)
  // can authenticate as this worker after login and app-lock unlocks.
  saveSupabaseAuth({
    accessToken: data?.access_token ?? null,
    refreshToken: data?.refresh_token ?? null,
    expiresAt: data?.expires_at ?? null,
  })

  return data
}
