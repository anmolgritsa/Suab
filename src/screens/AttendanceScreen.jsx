/**
 * AttendanceScreen.jsx — "Mark Attendance" (mockup 4).
 *
 * Location is validated BEFORE this screen mounts (App.jsx routes through the
 * Map API gate), so the worker is always at the factory here. The screen shows
 * the live date, day and time, and a single "Check In" button that always
 * calls the attendance check-in API (utils/attendanceApi.js) with the
 * device's real GPS fix, syncs the local data layer and moves on to the
 * Machine Allotment screen. All text comes from t() (see i18n.jsx).
 */

import { useEffect, useState } from 'react'
import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'
import PrimaryButton from '../components/PrimaryButton.jsx'
import Toast from '../components/Toast.jsx'
import AttendanceArt from '../components/AttendanceArt.jsx'
import { useI18n } from '../i18n.jsx'
import { getSession } from '../utils/storage.js'
import { findUserByEmployeeId, getCurrentUser, markAttendance } from '../data/db.js'
import { checkIn, CHECK_IN_ERROR } from '../utils/attendanceApi.js'

/* API error code → i18n key for the toast shown when the check-in fails. */
const CHECK_IN_TOASTS = {
  [CHECK_IN_ERROR.LOCATION]: 'attCheckInLocationOff',
  [CHECK_IN_ERROR.GEOFENCE]: 'attCheckInGeofence',
  [CHECK_IN_ERROR.API]: 'attCheckInApiError',
}

export default function AttendanceScreen({ attendanceRecord, onCheckIn }) {
  const { lang, t } = useI18n()
  const [toast, setToast] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [now, setNow] = useState(() => new Date())

  /* Live clock: date + day + time, refreshed every 15s. */
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(id)
  }, [])

  const checkedIn = Boolean(attendanceRecord)
  const dateLabel = now.toLocaleDateString(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  })
  const timeLabel = now.toLocaleTimeString(lang, {
    hour: 'numeric',
    minute: '2-digit',
  })

  /* "Check In" — always calls the check-in API with the device's real GPS
     fix, then syncs the local data layer (idempotent, one record per labour
     per day) and continues to the Machine Allotment. While the request is in
     flight the button is disabled and re-entrant clicks are ignored. */
  async function handleCheckIn() {
    if (submitting) return
    const current = getCurrentUser()
    const user = current
      ? findUserByEmployeeId(current.employeeId)
      : findUserByEmployeeId(getSession()?.employeeId)
    if (!user) {
      setToast(t('attCheckInFailed'))
      return
    }
    setSubmitting(true)
    try {
      const apiRecord = await checkIn()
      const { record } = markAttendance(user, { checkInAt: apiRecord?.check_in })
      onCheckIn(record) // App.jsx stores it and moves to the Machine Allotment
    } catch (error) {
      setToast(t(CHECK_IN_TOASTS[error.code] ?? 'attCheckInApiError'))
    } finally {
      setSubmitting(false)
    }
  }

  const title = checkedIn ? t('attMarkedTitle') : t('attMarkTitle')

  return (
    <div className="att att--at-location">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <div className="att__main">
        <div className="att__body">
          <AttendanceArt state="at-location" />
          <h1 className="att__title">{title}</h1>
          {/* <p className="att__subtitle">{subtitle}</p>/ */}
          {/* Live date, day and time — always current, locale-aware. */}
          <p className="att__distance">
            {dateLabel} · {timeLabel}
          </p>
        </div>

        <div className="att__actions">
          <PrimaryButton onClick={handleCheckIn} variant="primary" disabled={submitting}>
            {submitting ? t('attCheckInLoading') : t('attCheckIn')}
          </PrimaryButton>
        </div>
      </div>

      <footer className="att__footer">
        {/* Decorative wave tinted with the state colour (mockup bottom band). */}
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
