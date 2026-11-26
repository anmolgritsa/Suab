/**
 * SosButton.jsx — the red emergency button at the bottom of the labour
 * homepage (mockup: "SOS / EMERGENCY") and the supervisor dashboard.
 *
 * Tapping it opens a confirm dialog (a stray tap must not raise a false
 * alarm). Confirming calls the Emergency Alert API (utils/emergencyApi.js)
 * with the worker's Supabase JWT and the device's real GPS fix, then writes
 * a REAL SOS record to the SHARED `sosAlerts` collection (data/db.js) — the
 * supervisor's dashboard trips its blinking + sound alarm within ~1 s (sync
 * bridge) and the SOS screen lists the alert. The device-local mock event
 * (utils/storage.js) is kept for its existing readers.
 *
 * While the API call is in flight the send button is disabled (no duplicate
 * alerts); a failure keeps the dialog open with a friendly message so the
 * worker can retry.
 */

import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { AlertTriangleIcon, XIcon } from './icons.jsx';
import { getSession, saveSosEvent } from '../utils/storage.js';
import { addSosAlert, getCurrentLabour } from '../data/db.js';
import { getEmployeeAssignment } from '../data/assignments.js';
import { sendEmergencyAlert, EMERGENCY_ERROR } from '../utils/emergencyApi.js';

/**
 * Props:
 *  - onNotify(message) show a toast on the homepage after the alert
 */
export default function SosButton({ onNotify }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  async function handleConfirm() {
    if (sending) return; // no duplicate alerts while one is in flight
    setSending(true);
    setError(null);
    try {
      await sendEmergencyAlert('accident');
    } catch (err) {
      setSending(false);
      setError(
        err?.code === EMERGENCY_ERROR.ALREADY_ACTIVE
          ? t('sosAlreadyActive')
          : t('sosApiError'),
      );
      return;
    }
    const at = new Date().toISOString();
    saveSosEvent({ at }); // device-local mock event (existing behaviour)
    // REAL record → shared DB → supervisor alarm + SOS screen, live.
    const labour = getCurrentLabour();
    const machineNumber =
      getEmployeeAssignment(getSession()?.employeeId)?.machineId ?? null;
    addSosAlert({
      labourId: labour.id,
      labourName: labour.name,
      machineNumber,
      reportedAt: at,
    });
    setSending(false);
    setConfirming(false);
    onNotify?.(t('sosSent'));
  }

  return (
    <>
      <button
        type="button"
        className="sos-button"
        onClick={() => setConfirming(true)}
      >
        <span className="sos-button__sos">{t('sos')}</span>
        <span className="sos-button__label">{t('emergency')}</span>
      </button>

      {confirming && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => !sending && setConfirming(false)}
        >
          <div
            className="sos-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-label={t('sosConfirmTitle')}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal__close"
              aria-label={t('close')}
              onClick={() => !sending && setConfirming(false)}
            >
              <XIcon size={18} />
            </button>

            <span className="sos-dialog__icon" aria-hidden="true">
              <AlertTriangleIcon size={30} />
            </span>
            <h2 className="modal__title">{t('sosConfirmTitle')}</h2>
            <p className="modal__subtitle">{t('sosConfirmBody')}</p>

            {error && <p className="sos-dialog__error">{error}</p>}

            <div className="sos-dialog__actions">
              <button
                type="button"
                className="sos-dialog__cancel"
                disabled={sending}
                onClick={() => setConfirming(false)}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                className="sos-dialog__send"
                disabled={sending}
                onClick={handleConfirm}
              >
                {sending ? t('sosSending') : t('sosConfirmSend')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
