
/**
 * MachineAllotmentScreen.jsx — "Machine Allotment".
 *
 * Step 3 of the daily flow: after checking in, the worker sees today's
 * assignment — the machine number and the job it runs — and taps Next
 * to reach the homepage.
 *
 * Date, day and time are displayed using the same live clock
 * implementation as AttendanceScreen.
 */

import { useEffect, useRef, useState } from 'react'
import allotmentImageUrl from '../assets/allotment-machine.png'
import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'
import PrimaryButton from '../components/PrimaryButton.jsx'
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CogIcon,
  WrenchIcon,
} from '../components/icons.jsx'
import { useI18n } from '../i18n.jsx'
import { updateAssignmentStatus } from '../utils/assignmentsApi.js'
import { saveAllotment, saveAssignedQuantity } from '../utils/storage.js'

export default function MachineAllotmentScreen({
  assignment,
  onRetryAssignment,
  onBack,
  onConfirm,
  onOpenScreen,
}) {
  // Translation and language
  const { lang, t } = useI18n()

  // Live date and time — same as AttendanceScreen
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(id)
  }, [])

  const dateLabel = now.toLocaleDateString(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  })

  const timeLabel = now.toLocaleTimeString(lang, {
    hour: 'numeric',
    minute: '2-digit',
  })

  // Shared Assignments API state owned by App
  const { status, data } = assignment ?? {
    status: 'idle',
    data: null,
  }

  const [starting, setStarting] = useState(false)
  const [startFailed, setStartFailed] = useState(false)

  const inFlightRef = useRef(new Set())
  const startedRef = useRef(new Set())

  /**
   * Accept today's machine:
   * PATCH assignment status to in_progress,
   * save allotment locally and move to homepage.
   */
  async function handleNext() {
    const assignmentId = data?.work_assignment_id ?? data?.id

    // Prevent duplicate API calls
    if (
      !assignmentId ||
      startedRef.current.has(assignmentId) ||
      inFlightRef.current.has(assignmentId)
    ) {
      if (!assignmentId) setStartFailed(true)
      return
    }

    inFlightRef.current.add(assignmentId)
    setStarting(true)
    setStartFailed(false)

    try {
      await updateAssignmentStatus(assignmentId, 'in_progress')

      startedRef.current.add(assignmentId)

      // Save machine allotment
      const stamped = saveAllotment({
        machineId: data.machine_number,
        machineName: data.machine_number,
        machineType: data.product_type,
        targetQuantity: data.quantity_target,
        acceptedAt: data.accepted_at ?? new Date().toISOString(),
      })

      // Save assigned quantity
      if (
        Number.isFinite(data.quantity_target) &&
        data.quantity_target > 0
      ) {
        saveAssignedQuantity(data.quantity_target)
      }

      onConfirm(stamped)
    } catch {
      // Allow retry if API request fails
      inFlightRef.current.delete(assignmentId)
      setStartFailed(true)
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="home allot">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      {/* Back to attendance */}
      <button
        type="button"
        className="back-button home__back"
        aria-label={t('backToCheckIn')}
        onClick={onBack}
      >
        <ArrowLeftIcon size={18} aria-hidden="true" />
        <span>{t('backToCheckIn')}</span>
      </button>

      <div className="allot__main">
        <h1 className="screen__title">
          {t('allotTitle')}
        </h1>

        {/* Live date and time — same as AttendanceScreen */}
        <p className="att__distance">
          {dateLabel} · {timeLabel}
        </p>

        {/* Machine artwork */}
        <img
          className="allot__image"
          src={allotmentImageUrl}
          alt=""
          aria-hidden="true"
          draggable="false"
          loading="eager"
        />

        {/* Loading state */}
        {status === 'loading' && (
          <div className="allot__state" role="status">
            <span
              className="loc-spinner"
              aria-hidden="true"
            />
            <p className="allot__state-text">
              {t('allotLoading')}
            </p>
          </div>
        )}

        {/* Empty state */}
        {!data && status === 'empty' && (
          <div className="allot__state">
            <p className="allot__state-text">
              {t('allotEmptySub')}
            </p>
          </div>
        )}

        {/* Error / retry state */}
        {!data &&
          status !== 'empty' &&
          status !== 'loading' && (
            <div className="allot__state">
              <p className="allot__state-text">
                {t('allotErrorSub')}
              </p>

              <PrimaryButton onClick={onRetryAssignment}>
                {t('allotRetry')}
              </PrimaryButton>
            </div>
          )}

        {/* Assignment details */}
        {data && status !== 'loading' && (
          <>
            <div className="allot__cards">

              {/* Machine number */}
              <button
                type="button"
                className="allot-card allot-card--machine allot-card--tap"
                onClick={() =>
                  onOpenScreen('machine-inputs')
                }
              >
                <span
                  className="allot-card__badge"
                  aria-hidden="true"
                >
                  <CogIcon size={34} />
                </span>

                <span className="allot-card__text">
                  <span className="allot-card__label">
                    {t('allotMachineNo')}
                  </span>

                  <strong className="allot-card__value">
                    {data.machine_number}
                  </strong>
                </span>

                <span
                  className="allot-card__chevron"
                  aria-hidden="true"
                >
                  <ChevronRightIcon size={22} />
                </span>
              </button>

              {/* Job / output */}
              <button
                type="button"
                className="allot-card allot-card--job allot-card--tap"
                onClick={() =>
                  onOpenScreen('product-dimensions')
                }
              >
                <span
                  className="allot-card__badge"
                  aria-hidden="true"
                >
                  <WrenchIcon size={34} />
                </span>

                <span className="allot-card__text">
                  <span className="allot-card__label">
                    {t('allotJob')}
                  </span>

                  <strong className="allot-card__value">
                    {data.product_type}
                  </strong>
                </span>

                <span
                  className="allot-card__chevron"
                  aria-hidden="true"
                >
                  <ChevronRightIcon size={22} />
                </span>
              </button>
            </div>

            {/* Actions */}
            <div className="allot__actions">
              <PrimaryButton
                onClick={handleNext}
                disabled={starting}
              >
                {starting
                  ? t('allotStarting')
                  : t('allotNext')}
              </PrimaryButton>

              {/* Start another shift */}
              {/* <div className="allot__more">
                <PrimaryButton
                  variant="purple"
                  onClick={() =>
                    onOpenScreen('machine-allotment')
                  }
                >
                  {t('allotStartAnotherShift')}
                </PrimaryButton>
              </div> */}

              {/* Assignment API error */}
              {startFailed && (
                <p
                  className="allot__api-error"
                  role="alert"
                >
                  {t('allotStatusError')}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
