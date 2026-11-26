/**
 * NotAtLocationScreen.jsx — "Not at Location" (map gate OUTSIDE_GEOFENCE).
 *
 * Reuses the attendance screen's not-at-location design (coral theme, the
 * shared AttendanceArt). "Try Again" re-runs the location validation: an
 * OUTSIDE_GEOFENCE verdict keeps the worker here, INSIDE_GEOFENCE continues
 * to the check-in page and LOCATION_DISABLED opens the enable-location
 * screen (all routed by App.jsx via onResult).
 */

import { useState } from 'react'
import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'
import PrimaryButton from '../components/PrimaryButton.jsx'
import Toast from '../components/Toast.jsx'
import AttendanceArt from '../components/AttendanceArt.jsx'
import { useI18n } from '../i18n.jsx'
import { MAP_STATUS, runLocationCheck } from '../utils/mapApi.js'

export default function NotAtLocationScreen({ onResult }) {
  const { t } = useI18n()
  const [checking, setChecking] = useState(false)
  const [toast, setToast] = useState(null)

  /** Re-run the location validation (the coral button). */
  async function handleRetry() {
    if (checking) return
    setChecking(true)
    try {
      const status = await runLocationCheck()
      if (status === MAP_STATUS.OUTSIDE) {
        setToast(t('locStillOutside')) // still outside → stay on this screen
      } else {
        onResult(status) // INSIDE → check-in, DISABLED → enable-location
      }
    } catch {
      setToast(t('locCheckFailed'))
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="att att--not-at-location">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <div className="att__main">
        <div className="att__body">
          <AttendanceArt state="not-at-location" />
          <h1 className="att__title">{t('attNotAtTitle')}</h1>
          <p className="att__subtitle">{t('attNotAtSub')}</p>
        </div>
        <div className="att__actions">
          <PrimaryButton variant="coral" onClick={handleRetry} disabled={checking}>
            {checking ? t('locChecking') : t('screenRetry')}
          </PrimaryButton>
        </div>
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

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
