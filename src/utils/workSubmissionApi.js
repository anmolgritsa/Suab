/**
 * workSubmissionApi.js — the Work Submission API (shift-end product counts).
 *
 * POST {VITE_SUPABASE_URL}/functions/v1/work-submission
 *   Authorization: Bearer <the signed-in worker's Supabase JWT>
 *   body: { work_assignment_id, quantity_successful, quantity_rejected,
 *           quantity_reusable, notes?, attachment_url? }
 *
 * The JWT comes from the Supabase session saved at login (utils/storage.js
 * getSupabaseAuth) — never hardcoded. An expired token is refreshed once
 * (utils/mapApi.js refreshAuth) and the request retried, the same pattern
 * the attendance + assignments services use.
 */

import { getSupabaseAuth } from './storage.js';
import { refreshAuth } from './mapApi.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

/** Why a submission failed — the screen maps each to a friendly message. */
export const WORK_SUBMISSION_ERROR = {
  API: 'API', // network failure / non-OK response
  UNAUTHORIZED: 'UNAUTHORIZED', // expired/invalid JWT (refresh + retry once)
  NO_ASSIGNMENT: 'NO_ASSIGNMENT', // no today's assignment to submit against
};

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

/** One POST attempt. Throws typed errors; resolves with the response body. */
async function postSubmission(token, payload) {
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/work-submission`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    fail(WORK_SUBMISSION_ERROR.API, 'Network error while submitting work.');
  }
  if (response.status === 401) {
    fail(WORK_SUBMISSION_ERROR.UNAUTHORIZED, 'Session expired.');
  }
  if (!response.ok) {
    let message = 'Work submission failed.';
    try {
      const body = await response.json();
      if (body?.message || body?.error) message = body.message || body.error;
    } catch {
      // non-JSON error body — keep the generic message
    }
    fail(WORK_SUBMISSION_ERROR.API, message);
  }
  try {
    return await response.json();
  } catch {
    return null; // empty success body
  }
}

/**
 * Submit the shift's product counts against today's assignment.
 * `assignment` is the record fetched by the Assignments API (its id is the
 * work_assignment_id); the three counts are already validated by the screen.
 */
export async function submitWork({ assignment, successful, rejected, reusable }) {
  const workAssignmentId = assignment?.work_assignment_id ?? assignment?.id;
  if (!workAssignmentId) {
    fail(WORK_SUBMISSION_ERROR.NO_ASSIGNMENT, 'No work assignment for today.');
  }

  const auth = getSupabaseAuth();
  if (!auth?.accessToken) {
    fail(WORK_SUBMISSION_ERROR.API, 'Not signed in.');
  }

  const payload = {
    work_assignment_id: workAssignmentId,
    quantity_successful: successful,
    quantity_rejected: rejected,
    quantity_reusable: reusable,
  };

  try {
    return await postSubmission(auth.accessToken, payload);
  } catch (error) {
    if (error?.code !== WORK_SUBMISSION_ERROR.UNAUTHORIZED) throw error;
    // Expired token: exchange the refresh token once and retry.
    await refreshAuth();
    const retryToken = getSupabaseAuth()?.accessToken;
    if (!retryToken) {
      fail(WORK_SUBMISSION_ERROR.API, 'Session expired. Please log in again.');
    }
    return postSubmission(retryToken, payload);
  }
}
