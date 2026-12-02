/** Supabase reports API for input errors, machine defects and output errors. */
import { refreshAuth } from './mapApi.js'
import { getSupabaseAuth } from './storage.js'

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY
export const REPORTS_ENDPOINT = `${SUPABASE_URL}/functions/v1/reports`
export const REPORTS_ERROR = { API: 'API' }

function reportError(message) {
  const error = new Error(message)
  error.code = REPORTS_ERROR.API
  return error
}

async function postReport(token, payload) {
  let response
  try {
    response = await fetch(REPORTS_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw reportError('Network error while submitting the report.')
  }

  const data = await response.json().catch(() => null)
  if (response.status === 401) return { response, data }
  if (!response.ok) {
    throw reportError(data?.message || data?.error || `Report submission failed (${response.status}).`)
  }
  return { response, data }
}

/** POST the report, refreshing an expired Supabase session and retrying once.
    Only the audio recording and the photo/video attachment ride in `media` —
    no description or machine number is sent any more. */
export async function submitReport({ reportType, title, media }) {
  const auth = getSupabaseAuth()
  if (!auth?.accessToken) throw reportError('Please sign in again before submitting a report.')
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw reportError('The reports API is not configured. Check the Vite environment settings.')
  }

  const payload = {
    report_type: reportType,
    title,
    media: media ?? { photos: [], videos: [], audio: [] },
  }
  let result = await postReport(auth.accessToken, payload)
  if (result.response.status === 401) {
    try {
      await refreshAuth()
    } catch {
      throw reportError('Your session expired. Please sign in again.')
    }
    const token = getSupabaseAuth()?.accessToken
    if (!token) throw reportError('Your session expired. Please sign in again.')
    result = await postReport(token, payload)
  }
  return result.data?.data ?? null
}
