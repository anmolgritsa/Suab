/**
 * LocationCheckScreen.jsx — the transient location gate (map API).
 *
 * Shown right after a successful labour login and after the app lock is
 * unlocked (App.jsx routes labour here instead of straight to a protected
 * screen). It reads the device GPS fix and asks the map edge function for
 * a verdict, which App.jsx routes:
 *
 *   INSIDE_GEOFENCE   → the existing check-in page
 *   OUTSIDE_GEOFENCE  → the "not at location" screen
 *   LOCATION_DISABLED → the "enable location" screen
 *
 * API/network failures show a friendly message with a retry button — the
 * gate never silently routes anywhere. The in-flight ref guards against
 * duplicate checks (StrictMode runs effects twice in dev).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'
import PrimaryButton from '../components/PrimaryButton.jsx'
import { useI18n } from '../i18n.jsx'
import { runLocationCheck } from '../utils/mapApi.js'

export default function LocationCheckScreen({ onResult }) {
  const { t } = useI18n()
  const [error, setError] = useState('')
  const inFlight = useRef(false)

  const check = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setError('')
    try {
      onResult(await runLocationCheck())
    } catch {
      setError(t('locCheckFailed'))
    } finally {
      inFlight.current = false
    }
  }, [onResult, t])

  // Deferred so no state is set synchronously in the effect; the cleanup
  // also collapses StrictMode's double effect invocation into one check.
  useEffect(() => {
    const id = setTimeout(check, 0)
    return () => clearTimeout(id)
  }, [check])

  return (
    <div className="att att--at-location">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <div className="att__main">
        <div className="att__body">
          {!error && <span className="loc-spinner" aria-hidden="true" />}
          <h1 className="att__title">{t('locCheckingTitle')}</h1>
          <p className="att__subtitle">{t('locCheckingSub')}</p>
          {error && <p className="field__error">{error}</p>}
        </div>
        {error && (
          <div className="att__actions">
            <PrimaryButton onClick={check}>{t('screenRetry')}</PrimaryButton>
          </div>
        )}
      </div>

      <footer className="att__footer">
        <svg
          className="att__wave"
          viewBox="0 0 390 84"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 46C70 84 150 10 240 22c60 8 110-4 150 8v54H0z"
            fill="var(--att-tint)"
          />
        </svg>
      </footer>
    </div>
  )
}
