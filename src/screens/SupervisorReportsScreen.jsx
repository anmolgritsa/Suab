/**
 * SupervisorReportsScreen.jsx — "Reports" (supervisor workflow).
 *
 * Opened from the Supervisor dashboard's bottom-nav "Reports" tab
 * (App.jsx routes Employee ID 9977 here). Shows the labourers' submitted
 * work history from the supervisor API, filtered to the chosen day:
 *
 *   1. top bar      SUAB company logo + language dropdown
 *   2. back chip    round back button → the supervisor dashboard
 *   3. title        "Reports" + one-line hint
 *   4. date picker  native date input (defaults to today) — filters the
 *                   fetched history to the chosen day
 *   5. cards        one collapsible card per submission that day —
 *                   initials avatar, labour name, employee code, machine
 *                   number and a view icon; expanding reveals the
 *                   assignment (title + status chip), the metric chips
 *                   (target, successful, rejected, reusable), the product
 *                   type, the labourer's notes and the attachment link
 *   6. bottom nav   the shared SupervisorBottomNav — Reports is active,
 *                   Home returns to the dashboard, Alerts opens the
 *                   alerts screen
 *
 * The data comes from GET /supervisor/work-history (utils/supervisorApi.js)
 * — fetched automatically when the screen opens and on retry; NO demo or
 * static rows. Loading / empty / error states reuse the Supervisor
 * Attendance screen's pattern (spinner + message + retry button) with this
 * screen's palette. Records group by the local day of `submitted_at`,
 * newest first; one malformed record is skipped, never fatal.
 *
 * Props:
 *  - onBack()         return to the Supervisor dashboard
 *  - onOpenAlerts()   open the "Emergency Alerts" screen (App.jsx routes
 *                     to 'supervisor-alerts')
 */

import { useEffect, useRef, useState } from 'react';
import BrandLogo from '../components/BrandLogo.jsx';
import LanguageDropdown from '../components/LanguageDropdown.jsx';
import PrimaryButton from '../components/PrimaryButton.jsx';
import SupervisorBottomNav from '../components/SupervisorBottomNav.jsx';
import { useI18n } from '../i18n.jsx';
import { fetchWorkHistory, SUPERVISOR_ERROR } from '../utils/supervisorApi.js';
import {
  ArrowLeftIcon,
  CalendarIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  EyeIcon,
  PackageIcon,
  RefreshIcon,
  TargetIcon,
  XIcon,
} from '../components/icons.jsx';

// Avatar accent colors, cycled across the cards (the same soft palette the
// dashboard's action cards use).
const AVATAR_COLORS = ['blue', 'green', 'amber', 'purple', 'coral'];

// Assignment status → the status chip's color variant (unknown → blue).
const STATUS_STYLES = {
  assigned: 'blue',
  in_progress: 'amber',
  completed: 'green',
};

// Today's date as a YYYY-MM-DD string (the native date input's format).
function todayStr() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// An ISO timestamp → its LOCAL day as 'YYYY-MM-DD' (null when unparseable).
function dayKeyOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * One API work-history record → a card row. Defensive: a record missing
 * its labour/assignment objects still renders with '—' placeholders.
 */
function toRow(record, index) {
  const labour = record?.labour ?? {};
  const assignment = record?.assignment ?? {};
  const status = assignment.status ?? null;
  return {
    id: record?.id ?? `wh-${index}`,
    name: labour.name || '—',
    code: labour.employee_code || '',
    machine: assignment.machine_number || null,
    title: assignment.title || '',
    productType: assignment.product_type || '',
    status,
    statusClass: STATUS_STYLES[status] ?? 'blue',
    target: assignment.quantity_target ?? null,
    successful: record?.quantity_successful ?? 0,
    rejected: record?.quantity_rejected ?? 0,
    reusable: record?.quantity_reusable ?? 0,
    notes: record?.notes || null,
    attachmentUrl: record?.attachment_url || null,
    dateKey: dayKeyOf(record?.submitted_at),
    color: AVATAR_COLORS[index % AVATAR_COLORS.length],
  };
}

/* ### screen */
export default function SupervisorReportsScreen({ onBack, onOpenAlerts }) {
  /* ### state */
  const { t } = useI18n();

  // The fetched work history:
  //   { status: 'loading' | 'ready' | 'error', rows: [<card rows>] }
  // 'error' covers network failures, 5xx responses and a missing/expired
  // session. Rows render only when 'ready'.
  const [history, setHistory] = useState({ status: 'loading', rows: [] });

  // Bumped by the retry button so the fetch effect re-runs.
  const [reloadToken, setReloadToken] = useState(0);

  // Guards against a slow earlier response overwriting a newer one: only
  // the latest request may apply its result.
  const requestRef = useRef(0);

  // Which card is expanded (null = all collapsed).
  const [expandedId, setExpandedId] = useState(null);

  // The selected day as a YYYY-MM-DD string (native date input value).
  const [dateStr, setDateStr] = useState(todayStr());

  /* ### fetch */
  // Load the work history from the supervisor API. Runs on mount (the
  // page open — including navigating back to it, since App remounts the
  // screen) and on retry. No polling, no automatic refresh. The 'loading'
  // reset lives in the retry handler and the initial state — not here.
  useEffect(() => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;

    fetchWorkHistory()
      .then((records) => {
        if (requestRef.current !== requestId) return; // a newer request exists
        setHistory({ status: 'ready', rows: records.map(toRow) });
      })
      .catch((error) => {
        if (requestRef.current !== requestId) return;
        if (error?.code !== SUPERVISOR_ERROR.API) return; // stale request too
        setHistory({ status: 'error', rows: [] });
      });
  }, [reloadToken]);

  /* ### helpers */
  // Two-letter initials for a labourer's avatar circle (same helper as the
  // attendance screen).
  function initials(name) {
    return name
      .split(' ')
      .map((part) => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  // Retry the failed fetch: back to loading, then the fetch effect re-runs.
  function retry() {
    setHistory({ status: 'loading', rows: [] });
    setReloadToken((token) => token + 1);
  }

  /* ### derived */
  // The chosen day's rows, newest submission first (the API already sends
  // newest first; the sort keeps that guarantee if it ever changes).
  const dayRows =
    history.status === 'ready'
      ? history.rows
          .filter((row) => row.dateKey === dateStr)
          .sort((a, b) => String(b.dateKey).localeCompare(String(a.dateKey)))
      : [];

  return (
    <div className="home suprep">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <button
        type="button"
        className="back-button home__back"
        aria-label={t('supRepBack')}
        onClick={onBack}
      >
        <ArrowLeftIcon size={18} aria-hidden="true" />
        <span>{t('supRepBack')}</span>
      </button>

      <h1 className="screen__title">{t('supRepTitle')}</h1>
      <p className="screen__subtitle">{t('supRepSub')}</p>

      <main className="suprep__body">
        {/* Date picker — native input, defaults to today. */}
        <label className="suprep__date">
          <CalendarIcon size={18} aria-hidden="true" />
          <input
            type="date"
            value={dateStr}
            max={todayStr()}
            aria-label={t('supRepDateLabel')}
            onChange={(event) => setDateStr(event.target.value)}
          />
        </label>

        {/* Loading — the shared spinner + a quiet message. */}
        {history.status === 'loading' && (
          <div className="suprep__state" role="status">
            <span className="loc-spinner" aria-hidden="true" />
            <p className="suprep__state-text">{t('supRepLoading')}</p>
          </div>
        )}

        {/* Error — message + retry (the fetch effect re-runs on click). */}
        {history.status === 'error' && (
          <div className="suprep__state">
            <p className="suprep__state-text">{t('supRepError')}</p>
            <PrimaryButton onClick={retry}>{t('supRepRetry')}</PrimaryButton>
          </div>
        )}

        {/* Ready — the day's cards, or the empty state when none. */}
        {history.status === 'ready' &&
          (dayRows.length > 0 ? (
            <ul className="suprep__list">
              {dayRows.map((row) => (
                <li key={row.id} className="suprep__card">
                  <button
                    type="button"
                    className="suprep__head"
                    aria-expanded={expandedId === row.id}
                    onClick={() =>
                      setExpandedId((current) => (current === row.id ? null : row.id))
                    }
                  >
                    <span
                      className={`suprep__avatar suprep__avatar--${row.color}`}
                      aria-hidden="true"
                    >
                      {initials(row.name)}
                    </span>
                    <span className="suprep__text">
                      <strong>{row.name}</strong>
                      <small>
                        {row.code}
                        {row.machine ? ` · ${row.machine}` : ''}
                      </small>
                    </span>
                    <span className="suprep__view">
                      <EyeIcon size={16} aria-hidden="true" />
                      <ChevronDownIcon
                        size={16}
                        className="suprep__chevron"
                        aria-hidden="true"
                      />
                      <span className="sr-only">
                        {expandedId === row.id
                          ? t('supRepCollapse')
                          : t('supRepExpand')}
                      </span>
                    </span>
                  </button>

                  {expandedId === row.id && (
                    <div className="suprep__detail">
                      {/* Assignment title + status chip. */}
                      <p className="suprep__job">
                        <strong>{row.title || '—'}</strong>
                        <span
                          className={`suprep__status suprep__status--${row.statusClass}`}
                        >
                          {String(row.status ?? '').replace('_', ' ') || '—'}
                        </span>
                      </p>

                      {/* Metric chips — target, successful, rejected,
                          reusable (the same grid the old screen used). */}
                      <div className="suprep__metrics">
                        <div className="suprep__metric suprep__metric--blue">
                          <TargetIcon size={18} aria-hidden="true" />
                          <strong>{row.target ?? '—'}</strong>
                          <small>{t('supRepTarget')}</small>
                        </div>
                        <div className="suprep__metric suprep__metric--green">
                          <CheckCircleIcon size={18} aria-hidden="true" />
                          <strong>{row.successful}</strong>
                          <small>{t('supRepSuccess')}</small>
                        </div>
                        <div className="suprep__metric suprep__metric--coral">
                          <XIcon size={18} aria-hidden="true" />
                          <strong>{row.rejected}</strong>
                          <small>{t('supRepRejected')}</small>
                        </div>
                        <div className="suprep__metric suprep__metric--amber">
                          <RefreshIcon size={18} aria-hidden="true" />
                          <strong>{row.reusable}</strong>
                          <small>{t('supRepReusable')}</small>
                        </div>
                      </div>

                      {/* Product type, the labourer's notes and the
                          attachment link — only when the API sent them. */}
                      {row.productType && (
                        <p className="suprep__meta">
                          <PackageIcon size={14} aria-hidden="true" />
                          <span>{row.productType}</span>
                        </p>
                      )}
                      {row.notes && (
                        <p className="suprep__meta suprep__meta--notes">{row.notes}</p>
                      )}
                      {row.attachmentUrl && (
                        <a
                          className="suprep__attach"
                          href={row.attachmentUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t('supRepAttachment')}
                        </a>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="suprep__empty">{t('supRepNoData')}</p>
          ))}
      </main>

      {/* Bottom tab navigation — Reports is active; Home returns to the
          dashboard, Alerts opens the alerts screen. */}
      <SupervisorBottomNav active="reports" onHome={onBack} onAlerts={onOpenAlerts} />
    </div>
  );
}
