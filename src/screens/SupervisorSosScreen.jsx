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
import { fetchEmergencyAlerts } from '../utils/supervisorApi.js';
import {
  formatDateHeading,
  groupRows,
  initials,
  toRow,
  TYPE_KEYS,
} from '../utils/sosAlertRows.js';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  FactoryIcon,
  MapPinIcon,
} from '../components/icons.jsx';

/* ### screen */
export default function SupervisorSosScreen({ onBack }) {
  /* ### state */
  const { t } = useI18n();

  // The feed — fetched from GET /supervisor/emergency-alerts:
  //   { status: 'loading' | 'ready' | 'error', groups: [<date groups>] }
  // 'error' covers network failures, 5xx responses and a missing/expired
  // session. The groups render only when 'ready' — never a silent blank.
  const [feed, setFeed] = useState({ status: 'loading', groups: [] });

  // Bumped by the retry button so the fetch effect re-runs.
  const [reloadToken, setReloadToken] = useState(0);

  // Guards against a slow earlier response overwriting a newer one: only
  // the latest request may apply its result.
  const requestRef = useRef(0);

  // Session-local status changes (the supervisor API exposes only the read
  // endpoint so far): alert id → 'acknowledged' | 'resolved'. Applied over
  // the fetched rows so a card re-renders with its new badge immediately.
  const [statusOverrides, setStatusOverrides] = useState({});

  // Transient toast after a status change.
  const [toast, setToast] = useState(null);

  /* ### fetch */
  // Load the emergency alerts from the supervisor API. Runs on mount (the
  // screen open — App remounts the screen, so returning re-fetches) and on
  // retry. No polling, no automatic refresh. The 'loading' reset lives in
  // the retry handler and the initial state — not here.
  useEffect(() => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;

    fetchEmergencyAlerts()
      .then((records) => {
        if (requestRef.current !== requestId) return; // a newer request exists
        const rows = (Array.isArray(records) ? records : [])
          .map(toRow)
          .filter(Boolean); // one malformed record skipped, never fatal
        setFeed({ status: 'ready', groups: groupRows(rows) });
      })
      .catch((error) => {
        if (requestRef.current !== requestId) return; // a newer request exists
        // ANY failure must surface as the error state — a swallowed rejection
        // would leave the screen stuck on the loading spinner forever.
        console.error('[suab] SOS alerts fetch failed:', error);
        setFeed({ status: 'error', groups: [] });
      });
  }, [reloadToken]);

  /* ### actions */
  // Acknowledge or resolve an SOS. The supervisor API exposes only the read
  // endpoint so far, so the change is kept session-local (statusOverrides):
  // the card re-renders with the new status badge and the action disappears;
  // the toast confirms it.
  function act(row, status) {
    setStatusOverrides((current) => ({ ...current, [row.id]: status }));
    setToast(
      status === 'resolved'
        ? t('sosScreenToastResolved')
        : t('sosScreenToastAcknowledged'),
    );
  }

  // Retry the failed fetch: back to loading, then the fetch effect re-runs.
  function retry() {
    setFeed({ status: 'loading', groups: [] });
    setReloadToken((token) => token + 1);
  }

  /* ### render */
  // The card's effective status: the session-local override (Acknowledge /
  // Resolve tapped this session) over the status the API sent.
  const effectiveStatus = (row) => statusOverrides[row.id] ?? row.status;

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
        {/* Loading — the shared spinner + a quiet message. */}
        {feed.status === 'loading' && (
          <div className="supal__state" role="status">
            <span className="loc-spinner" aria-hidden="true" />
            <p className="supal__state-text">{t('sosScreenLoading')}</p>
          </div>
        )}

        {/* Error — message + retry (the fetch effect re-runs on click). */}
        {feed.status === 'error' && (
          <div className="supal__state">
            <p className="supal__state-text">{t('sosScreenError')}</p>
            <PrimaryButton onClick={retry}>{t('sosScreenRetry')}</PrimaryButton>
          </div>
        )}

        {/* Ready — the date-wise groups, or the empty state when none. */}
        {feed.status === 'ready' &&
          (feed.groups.length === 0 ? (
            /* Empty state — no real SOS alerts yet (no demo rows are shown). */
            <p className="supal__empty">{t('sosScreenEmpty')}</p>
          ) : (
          feed.groups.map((group) => (
            <section key={group.dateKey} className="supal__date-group">
              <h2 className="supal__date-heading">
                {formatDateHeading(group.dateKey)}
              </h2>
              <ul className="supal__list">
                {group.rows.map((row) => {
                  const status = effectiveStatus(row);
                  return (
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

                    {/* Map link — locate the labourer when the alert was
                        raised with GPS coordinates. */}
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
                  );
                })}
              </ul>
            </section>
          ))
          ))}
      </main>

      {/* Bottom tab navigation — Home returns to the dashboard; Reports and
          Alerts open their screens. */}
      <SupervisorBottomNav onHome={onBack} />

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  );
}
