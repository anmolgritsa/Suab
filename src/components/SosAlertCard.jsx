/**
 * SosAlertCard.jsx — one emergency (SOS) alert card, shared by the
 * supervisor SOS screen (SupervisorSosScreen) and the Alerts screen's SOS
 * section (SupervisorAlertsScreen), so both surfaces render the exact same
 * card for GET /supervisor/emergency-alerts records.
 *
 * The card shows everything the API record carries that a supervisor needs
 * in an emergency:
 *   - the labourer's initials avatar, name, employee code and the local
 *     time the alert was raised
 *   - the emergency-type badge (accident / medical / fire / other)
 *   - the assigned machine number and job title (from current_assignment)
 *   - the emergency message, when the record carries one
 *   - a Google Maps link when the alert has GPS coordinates (the "area")
 *   - the status badge (Active / Acknowledged / Resolved)
 *   - Acknowledge / Resolve actions while not resolved (the supervisor API
 *     exposes only the read endpoint, so the screens keep the change
 *     session-local and pass it up through onAct)
 *
 * Props:
 *  - row      one mapped row from utils/sosAlertRows.js → toRow()
 *  - status   the EFFECTIVE status ('active' | 'acknowledged' | 'resolved')
 *             — the screen applies its session-local overrides before
 *             passing it in
 *  - onAct(row, status)  Acknowledge / Resolve tapped
 */
import { useI18n } from '../i18n.jsx';
import { initials, TYPE_KEYS } from '../utils/sosAlertRows.js';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  FactoryIcon,
  MapPinIcon,
} from './icons.jsx';

export default function SosAlertCard({ row, status, onAct }) {
  const { t } = useI18n();

  const statusLabel = (value) =>
    value === 'resolved'
      ? t('sosScreenResolved')
      : value === 'acknowledged'
        ? t('sosScreenAcknowledged')
        : t('sosScreenActive');

  const statusIcon = (value) =>
    value === 'resolved' ? (
      <CheckCircleIcon size={12} aria-hidden="true" />
    ) : value === 'acknowledged' ? (
      <ClockIcon size={12} aria-hidden="true" />
    ) : (
      <AlertTriangleIcon size={12} aria-hidden="true" />
    );

  /* ### card-jsx */
  return (
    <li className="supal__card">
      <div className="supal__head">
        <span
          className={`supal__avatar supal__avatar--${row.color}`}
          aria-hidden="true"
        >
          {initials(row.name)}
        </span>
        <span className="supal__who">
          <strong>{row.name}</strong>
          <small>
            {row.code}
            {row.at ? ` · ${row.at}` : ''}
          </small>
        </span>
        <span className="supal__type supal__type--sos">
          <AlertTriangleIcon size={12} aria-hidden="true" />
          {t(TYPE_KEYS[row.emergencyType] ?? TYPE_KEYS.other)}
        </span>
      </div>

      {/* Machine number — from the labourer's assigned job. */}
      {row.machineNumber ? (
        <div className="supal__media">
          <span className="supal__thumb supal__thumb--photo">
            <FactoryIcon size={13} aria-hidden="true" />
            {t('sosScreenMachine')} {row.machineNumber}
          </span>
        </div>
      ) : null}

      {/* The assigned job title, when the alert carries one. */}
      {row.jobTitle ? (
        <p className="supal__desc">{row.jobTitle}</p>
      ) : null}

      {/* Emergency details — the message the SOS carries. */}
      {row.message ? (
        <p className="supal__message">{row.message}</p>
      ) : null}

      {/* Map link — locate the labourer when the alert was raised with GPS
          coordinates. */}
      {row.mapUrl ? (
        <a
          className="supal__map"
          href={row.mapUrl}
          target="_blank"
          rel="noreferrer"
        >
          <MapPinIcon size={14} aria-hidden="true" />
          <span>{t('sosScreenMap')}</span>
        </a>
      ) : null}

      <div className="supal__meta">
        <span
          className={`supal__status supal__status--${
            status === 'active' ? 'new' : status
          }`}
        >
          {statusIcon(status)}
          {statusLabel(status)}
        </span>
      </div>

      {status !== 'resolved' && (
        <div className="supal__actions">
          {status === 'active' ? (
            <button
              type="button"
              className="supal__act supal__act--acknowledge"
              onClick={() => onAct?.(row, 'acknowledged')}
            >
              <ClockIcon size={14} aria-hidden="true" />
              <span>{t('sosScreenAcknowledge')}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="supal__act supal__act--resolve"
            onClick={() => onAct?.(row, 'resolved')}
          >
            <CheckCircleIcon size={14} aria-hidden="true" />
            <span>{t('sosScreenResolve')}</span>
          </button>
        </div>
      )}
    </li>
  );
}
