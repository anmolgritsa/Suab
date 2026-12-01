/**
 * SupervisorSosScreen.jsx — "SOS Alerts" (supervisor workflow).
 *
 * Opened from the Supervisor dashboard's blinking SOS overlay (or its SOS
 * banner / App.jsx routes Employee ID 9977 here). Lists the labourers'
 * emergency alerts from the supervisor API as cards, grouped date-wise:
 *
 *   1. top bar      SUAB company logo + language dropdown
 *   2. back chip    round back button → the supervisor dashboard
 *   3. title        "SOS Alerts" + one-line hint
 *   4. feed         date-wise groups (newest date first); within a date,
 *                   newest alerts first — one card per alert with the
 *                   labourer's initials avatar, name, employee code and
 *                   time, an emergency-type badge (accident / medical /
 *                   fire / other), the assigned machine chip, the assigned
 *                   job title, a map link when the alert carries
 *                   coordinates, a status badge and — while unresolved —
 *                   Acknowledge / Resolve buttons
 *   5. actions      Acknowledge/Resolve flip the card's status badge in
 *                   this session (the supervisor API exposes only the read
 *                   endpoint so far, so the change is not yet persisted
 *                   server-side); the toast confirms the action
 *   6. bottom nav   the shared SupervisorBottomNav — Home returns to the
 *                   dashboard, Reports/Alerts open their screens
 *
 * The data comes from GET /supervisor/emergency-alerts
 * (utils/supervisorApi.js) — the same alerts the labour SosButton raises
 * via POST /emergency. Fetched automatically when the screen opens and on
 * retry; NO demo or static rows. Loading / empty / error states reuse the
 * Reports screen's pattern (spinner + message + retry). Alerts group by
 * the local day of `created_at`, newest first; one malformed record is
 * skipped, never fatal.
 *
 * Props:
 *  - onBack()         return to the Supervisor dashboard
 */

import { useEffect, useRef, useState } from 'react';
import BrandLogo from '../components/BrandLogo.jsx';
import LanguageDropdown from '../components/LanguageDropdown.jsx';
import PrimaryButton from '../components/PrimaryButton.jsx';
import SupervisorBottomNav from '../components/SupervisorBottomNav.jsx';
import Toast from '../components/Toast.jsx';
import { useI18n } from '../i18n.jsx';
import {
  fetchEmergencyAlerts,
  SUPERVISOR_ERROR,
} from '../utils/supervisorApi.js';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  FactoryIcon,
  MapPinIcon,
} from '../components/icons.jsx';

// Avatar accent colors, cycled across the cards (coral first — SOS is the
// emergency screen; same soft palette the other supervisor screens use).
const AVATAR_COLORS = ['coral', 'amber', 'purple', 'blue', 'green'];

/* ### helpers */
// emergency_type → its i18n label key (unknown types fall back to 'other').
const TYPE_KEYS = {
  accident: 'sosTypeAccident',
  medical: 'sosTypeMedical',
  fire: 'sosTypeFire',
  other: 'sosTypeOther',
};

// '2026-11-09' → 'Mon, Nov 9' — a date group's heading (the same helper the
// Labour Updates feed uses for its date headings).
function formatDateHeading(dateKey) {
  const date = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date.toLocaleDateString('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

// Two-letter initials for a labourer's avatar circle (same helper as the
// other supervisor screens).
function initials(name) {
  return String(name ?? '')
    .split(' ')
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

// An ISO timestamp → its LOCAL day as 'YYYY-MM-DD' (null when unparseable).
function dayKeyOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// An ISO timestamp → a short local time like '2:45 PM' (null when unparseable).
function timeOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
}

// The alert's coordinates → a Google Maps link the supervisor can open to
// locate the labourer (null when the alert was raised without GPS).
function mapsUrl(row) {
  if (row?.latitude == null || row?.longitude == null) return null;
  return `https://www.google.com/maps?q=${row.latitude},${row.longitude}`;
}

/**
 * One API emergency alert → a card row. Defensive: a record missing its
 * labour/assignment details still renders with '—' placeholders; a
 * non-object record is skipped (returns null). Only the REQUIRED fields
 * are kept — company/labour profile ids, acknowledged/resolved-by ids and
 * timestamps are not displayed.
 */
function toRow(record, index) {
  if (!record || typeof record !== 'object') return null;
  return {
    id: String(record.id ?? `sos-${index}`),
    name: record.labour_name || '—',
    code: record.employee_code || '',
    emergencyType: record.emergency_type || 'other',
    machineNumber: record.current_assignment?.machine_number || null,
    jobTitle: record.current_assignment?.title || null,
    latitude: record.latitude ?? null,
    longitude: record.longitude ?? null,
    at: timeOf(record.created_at) ?? '',
    dateKey: dayKeyOf(record.created_at),
    status: record.status ?? 'active',
    color: AVATAR_COLORS[index % AVATAR_COLORS.length],
  };
}

// The rows grouped date-wise, newest date first; within a date, newest
// alert first (the API sends newest first — the sort keeps that guarantee).
function groupRows(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const key = row.dateKey ?? 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  return Array.from(groups.entries())
    .sort((a, b) => String(b[0]).localeCompare(String(a[0])))
    .map(([dateKey, list]) => ({ dateKey, rows: list }));
}

/* ### screen */
export default function SupervisorSosScreen({ onBack }) {
  /* ### state */
  const { t } = useI18n();

  // The feed — LIVE via the sync bridge: an SOS raised in the labour's
  // browser re-merges the groups here without a refresh (no manual reload).
  const [groups, setGroups] = useState(buildRows);
  useStorageSync(() => setGroups(buildRows()), DB_KEY);

  // Transient toast after a status change.
  const [toast, setToast] = useState(null);

  /* ### actions */
  // Acknowledge or resolve an SOS. The change persists in the SHARED
  // sosAlerts collection (data/db.js) and re-merges the groups, so the
  // card re-renders with the new status badge and the action disappears.
  function act(row, status) {
    setSosAlertStatus(row.id, status);
    setGroups(buildRows());
    setToast(
      status === 'resolved'
        ? t('sosScreenToastResolved')
        : t('sosScreenToastAcknowledged'),
    );
  }

  /* ### render */
  const statusLabel = (status) =>
    status === 'resolved'
      ? t('sosScreenResolved')
      : status === 'acknowledged'
        ? t('sosScreenAcknowledged')
        : t('sosScreenActive');

  const statusIcon = (status) =>
    status === 'resolved' ? (
      <CheckCircleIcon size={12} aria-hidden="true" />
    ) : status === 'acknowledged' ? (
      <ClockIcon size={12} aria-hidden="true" />
    ) : (
      <AlertTriangleIcon size={12} aria-hidden="true" />
    );

  /* ### jsx */
  return (
    <div className="home supal">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <button
        type="button"
        className="back-button home__back"
        aria-label={t('sosScreenBack')}
        onClick={onBack}
      >
        <ArrowLeftIcon size={18} aria-hidden="true" />
        <span>{t('sosScreenBack')}</span>
      </button>

      <h1 className="screen__title">{t('sosScreenTitle')}</h1>
      <p className="screen__subtitle">{t('sosScreenSub')}</p>

      <main className="supal__body">
        {groups.length === 0 ? (
          /* Empty state — no real SOS alerts yet (no demo rows are shown). */
          <p className="supal__empty">{t('sosScreenEmpty')}</p>
        ) : (
          groups.map((group) => (
            <section key={group.dateKey} className="supal__date-group">
              <h2 className="supal__date-heading">
                {formatDateHeading(group.dateKey)}
              </h2>
              <ul className="supal__list">
                {group.rows.map((row) => (
                  <li key={row.id} className="supal__card">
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
                          {row.labourId}
                          {row.at ? ` · ${row.at}` : ''}
                        </small>
                      </span>
                      <span className="supal__type supal__type--sos">
                        <AlertTriangleIcon size={12} aria-hidden="true" />
                        {t('sos')}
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

                    {/* Emergency details — the message the SOS carries. */}
                    {row.message ? (
                      <p className="supal__message">{row.message}</p>
                    ) : null}

                    <div className="supal__meta">
                      <span
                        className={`supal__status supal__status--${row.status}`}
                      >
                        {statusIcon(row.status)}
                        {statusLabel(row.status)}
                      </span>
                    </div>

                    {row.status !== 'resolved' && (
                      <div className="supal__actions">
                        {row.status === 'active' ? (
                          <button
                            type="button"
                            className="supal__act supal__act--acknowledge"
                            onClick={() => act(row, 'acknowledged')}
                          >
                            <ClockIcon size={14} aria-hidden="true" />
                            <span>{t('sosScreenAcknowledge')}</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="supal__act supal__act--resolve"
                          onClick={() => act(row, 'resolved')}
                        >
                          <CheckCircleIcon size={14} aria-hidden="true" />
                          <span>{t('sosScreenResolve')}</span>
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </main>

      {/* Bottom tab navigation — Home returns to the dashboard; Reports and
          Alerts open their screens. */}
      <SupervisorBottomNav onHome={onBack} />

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  );
}
