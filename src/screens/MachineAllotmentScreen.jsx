/**
 * MachineAllotmentScreen.jsx — "Machine Allotment".
 *
 * Step 3 of the daily flow: after checking in, the worker sees today's
 * assignment — the machine number and the job it runs — and taps Next
 * to reach the homepage.
 *
 * The assignment comes from the live Assignments API (utils/assignmentsApi.js):
 * App fetches it once right after check-in and shares it with this screen
 * and the two detail screens (machine-inputs / product-dimensions) — no
 * per-page API calls. While it loads the page shows a spinner; on failure
 * a friendly message with a retry button; with no assignment, an empty note.
 *
 * The page has three buttons, in order:
 *   1. Machine No.  → MachineInputsScreen  (the raw materials the machine
 *                    consumes, with grade/spec per input)
 *   2. Job (output) → ProductDimensionsScreen (the finished product's
 *                    dimensions)
 *   3. Next         → accepts the assignment — PATCHes its status to
 *                    'in_progress' (utils/assignmentsApi.js
 *                    updateAssignmentStatus, one call per assignment) —
 *                    then confirms the allotment and opens the homepage.
 *                    While the PATCH runs the button is disabled; on
 *                    failure an error note appears and Next doubles as
 *                    the retry.
 *
 * A back chip under the header returns to the attendance screen (the
 * onBack prop App passes; same shared .back-button pill as the other
 * screens).
 *
 * All labels come from t() (see i18n.jsx).
 */

import { useRef, useState } from 'react'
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
  const { t } = useI18n()

  // { status: 'idle' | 'loading' | 'ready' | 'empty' | 'error', data } —
  // the shared Assignments API state owned by App.
  const { status, data } = assignment ?? { status: 'idle', data: null }

  // Accepting the assignment PATCHes its status to 'in_progress' — exactly
  // once per assignment. The guard lives in refs, not state: state updates
  // are async, so a fast double-click could pass a state-only check twice
  // before the next render disables the button. `inFlightRef` holds ids
  // with a PATCH on the wire (blocks the double-fire), `startedRef` ids
  // already flipped (blocks a repeat after success). On failure the id is
  // released so Next doubles as the retry button.
  const [starting, setStarting] = useState(false)
  const [startFailed, setStartFailed] = useState(false)
  const inFlightRef = useRef(new Set())
  const startedRef = useRef(new Set())

  /** Accept today's machine: start the assignment, then move on to the
      homepage. */
  async function handleNext() {
    const assignmentId = data?.work_assignment_id ?? data?.id
    // Synchronous single-fire guard — runs before any re-render can.
    if (
      !assignmentId ||
      startedRef.current.has(assignmentId) ||
      inFlightRef.current.has(assignmentId)
    ) {
      if (!assignmentId) setStartFailed(true) // a corrupt record — say so
      return
    }

    inFlightRef.current.add(assignmentId)
    setStarting(true)
    setStartFailed(false)
    try {
      await updateAssignmentStatus(assignmentId, 'in_progress')
      startedRef.current.add(assignmentId) // never PATCH this assignment again
      // Still saved even though it is not shown: the Product Submission
      // keypad caps at the machine's shift quota.
      const stamped = saveAllotment({
        machineId: data.machine_number,
        machineName: data.machine_number,
        machineType: data.product_type,
        targetQuantity: data.quantity_target,
        acceptedAt: data.accepted_at ?? new Date().toISOString(),
      })
      if (Number.isFinite(data.quantity_target) && data.quantity_target > 0) {
        saveAssignedQuantity(data.quantity_target)
      }
      onConfirm(stamped)
    } catch {
      // The PATCH failed (network / auth / server) — stay here, show the
      // error note and let the user retry; never proceed silently.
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

      {/* Back to the attendance screen — the shared round chip every
          sub-screen uses (see .back-button / .home__back in screens.css). */}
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
        <h1 className="screen__title">{t('allotTitle')}</h1>

        {/* Loading / empty / error states — the cards render only with data. */}
        {status === 'loading' && (
          <div className="allot__state" role="status">
            <span className="loc-spinner" aria-hidden="true" />
            <p className="allot__state-text">{t('allotLoading')}</p>
          </div>
        )}

        {!data && status === 'empty' && (
          <div className="allot__state">
            <p className="allot__state-text">{t('allotEmptySub')}</p>
          </div>
        )}

        {!data && status !== 'empty' && status !== 'loading' && (
          <div className="allot__state">
            <p className="allot__state-text">{t('allotErrorSub')}</p>
            <PrimaryButton onClick={onRetryAssignment}>{t('allotRetry')}</PrimaryButton>
          </div>
        )}

        {data && status !== 'loading' && (
          <>
            <div className="allot__cards">
              {/* 1. Machine number — tap to see the machine's input materials */}
              <button
                type="button"
                className="allot-card allot-card--machine allot-card--tap"
                onClick={() => onOpenScreen('machine-inputs')}
              >
                <span className="allot-card__badge" aria-hidden="true">
                  <CogIcon size={34} />
                </span>
                <span className="allot-card__text">
                  <span className="allot-card__label">{t('allotMachineNo')}</span>
                  <strong className="allot-card__value">{data.machine_number}</strong>
                </span>
                <span className="allot-card__chevron" aria-hidden="true">
                  <ChevronRightIcon size={22} />
                </span>
              </button>

              {/* 2. Job / output — tap to see the finished product's dimensions */}
              <button
                type="button"
                className="allot-card allot-card--job allot-card--tap"
                onClick={() => onOpenScreen('product-dimensions')}
              >
                <span className="allot-card__badge" aria-hidden="true">
                  <WrenchIcon size={34} />
                </span>
                <span className="allot-card__text">
                  <span className="allot-card__label">{t('allotJob')}</span>
                  <strong className="allot-card__value">{data.product_type}</strong>
                </span>
                <span className="allot-card__chevron" aria-hidden="true">
                  <ChevronRightIcon size={22} />
                </span>
              </button>
            </div>

            <div className="allot__actions">
              <PrimaryButton onClick={handleNext} disabled={starting}>
                {starting ? t('allotStarting') : t('allotNext')}
              </PrimaryButton>
              {startFailed && (
                <p className="allot__api-error" role="alert">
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
