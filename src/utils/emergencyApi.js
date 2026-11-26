/**
 * emergencyApi.js — the Emergency Alert API (SOS button).
 *
 * POST {VITE_SUPABASE_URL}/functions/v1/emergency
 *   Authorization: Bearer <the signed-in worker's Supabase JWT>
 *   body: { emergency_type, latitude?, longitude? }
 *
 * emergency_type must be one of: accident, medical, fire, other.
 * The device's real GPS fix (utils/mapApi.js getCurrentCoordinates) is sent
 * when available; when location is off/unavailable the alert is still sent
 * without coordinates rather than blocked — an SOS must never fail silently
 * because of GPS.
 *
 * The JWT comes from the Supabase session saved at login (utils/storage.js
 * getSupabaseAuth) — never hardcoded. An expired token is refreshed once
 * (utils/mapApi.js refreshAuth) and the request retried, the same pattern
 * the attendance + assignments + work-submission services use.
 */

import { getSupabaseAuth } from './storage.js';
import { refreshAuth, getCurrentCoordinates } from './mapApi.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

/** Why an alert failed — the screen maps each to a friendly message. */
export const EMERGENCY_ERROR = {
  API: 'API', // network failure / non-OK response
  UNAUTHORIZED: 'UNAUTHORIZED', // expired/invalid JWT (refresh + retry once)
  ALREADY_ACTIVE: 'ALREADY_ACTIVE', // the worker already has an active alert
};

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

/** One POST attempt. Throws typed errors; resolves with the response body. */
async function postAlert(token, payload) {
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/emergency`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    fail(EMERGENCY_ERROR.API, 'Network error while sending the alert.');
  }
  if (response.status === 401) {
    fail(EMERGENCY_ERROR.UNAUTHORIZED, 'Session expired.');
  }
  if (response.status === 409) {
    // The worker already has an ACTIVE alert — supervisors are notified.
    fail(EMERGENCY_ERROR.ALREADY_ACTIVE, 'An emergency alert is already active.');
  }
  if (!response.ok) {
    let message = 'Emergency alert failed.';
    try {
      const body = await response.json();
      if (body?.error || body?.message) message = body.error || body.message;
    } catch {
      // non-JSON error body — keep the generic message
    }
    fail(EMERGENCY_ERROR.API, message);
  }
  try {
    return await response.json();
  } catch {
    return null; // empty success body
  }
}

/**
 * Raise an emergency alert. `emergencyType` defaults to 'accident' (the
 * SOS button has no type selector). Resolves with the API response body.
 */
export async function sendEmergencyAlert(emergencyType = 'accident') {
  const auth = getSupabaseAuth();
  if (!auth?.accessToken) {
    fail(EMERGENCY_ERROR.API, 'Not signed in.');
  }

  // Real device coordinates when available; omitted when GPS is off so the
  // alert still reaches the backend.
  let payload = { emergency_type: emergencyType };
  try {
    const { latitude, longitude } = await getCurrentCoordinates();
    payload.latitude = latitude;
    payload.longitude = longitude;
  } catch {
    // location off / denied / timeout — send without coordinates
  }

  try {
    return await postAlert(auth.accessToken, payload);
  } catch (error) {
    if (error?.code !== EMERGENCY_ERROR.UNAUTHORIZED) throw error;
    // Expired token: exchange the refresh token once and retry.
    await refreshAuth();
    const retryToken = getSupabaseAuth()?.accessToken;
    if (!retryToken) {
      fail(EMERGENCY_ERROR.API, 'Session expired. Please log in again.');
    }
    return postAlert(retryToken, payload);
  }
}
