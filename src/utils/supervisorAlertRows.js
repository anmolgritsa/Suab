/**
 * supervisorAlertRows.js — pure mapping for the supervisor "Alerts" feed
 * (GET /supervisor/alerts, utils/supervisorApi.js → fetchSupervisorAlerts).
 * Turns the endpoint's records into the card rows and date-wise groups the
 * Alerts screen renders UNDER its emergency (SOS) section — the same row
 * shape sosAlertRows.js produces for the emergency feed, so both sections
 * share the screen's existing card components and date grouping.
 *
 * Kept free of React/JSX so plain-node tests can exercise the exact data
 * path — response record → row → date groups — without a browser (the same
 * seam tests/sos-alerts-api.test.mjs uses for the emergency feed).
 *
 * The endpoint needs a live supervisor JWT, so its record shape is mapped
 * DEFENSIVELY across the common field spellings — id, title/type,
 * message/body, created_at/timestamp, read status — and a record with
 * nothing displayable is skipped (null), never fatal.
 */

import { dayKeyOf, timeOf } from './sosAlertRows.js';

// The rows grouped date-wise, newest date first; within a date, newest
// alert first (the API sends newest first — the sort keeps that guarantee).
// The 'unknown' group (an unparseable created_at) always trails — a plain
// descending sort would put it first (letters collate after digits).
// Same rule as sosAlertRows.js → groupRows().
export function groupAlertRows(rows) {
  const groups = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const key = row?.dateKey ?? 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  return Array.from(groups.entries())
    .sort((a, b) => {
      if (a[0] === 'unknown') return 1;
      if (b[0] === 'unknown') return -1;
      return String(b[0]).localeCompare(String(a[0]));
    })
    .map(([dateKey, list]) => ({ dateKey, rows: list }));
}

// Avatar accent colors, cycled across the cards (the same soft palette the
// defect-report cards on the same screen use — blue first, SOS keeps coral).
export const AVATAR_COLORS = ['blue', 'green', 'amber', 'purple', 'coral'];

/**
 * The alert's read status across the common spellings:
 *   read / is_read / isRead booleans, a status of 'unread', or a read_at
 *   stamp. With NO read signal at all the alert counts as read (no "New"
 *   badge) — quieter than flagging every alert unread.
 */
function readStatusOf(record) {
  if (typeof record.read === 'boolean') return record.read;
  if (typeof record.is_read === 'boolean') return record.is_read;
  if (typeof record.isRead === 'boolean') return record.isRead;
  if (record.status === 'unread') return false;
  return true;
}

/**
 * One API alert record → a card row. Defensive across field spellings:
 *   title   ← title | type | alert_type | category
 *   message ← message | body | description | text
 *   at      ← created_at | createdAt | timestamp | time | date (local time)
 *   read    ← read | is_read | isRead | status 'read'/'unread'
 * A record with no displayable content (no title, message or parseable
 * time) is skipped — returns null, never breaks the feed.
 */
export function toAlertRow(record, index) {
  if (!record || typeof record !== 'object') return null;

  // Only parse a timestamp that is actually there — `new Date(null)` is the
  // 1970 epoch, not an error, and would fake a midnight time + date group.
  const timestamp =
    record.created_at ?? record.createdAt ?? record.timestamp ??
    record.time ?? record.date ?? null;
  const at = timestamp ? (timeOf(timestamp) ?? '') : '';
  const dateKey = timestamp ? dayKeyOf(timestamp) : null;

  const title =
    record.title ?? record.type ?? record.alert_type ?? record.category ?? null;
  const message =
    record.message ?? record.body ?? record.description ?? record.text ?? null;

  if (title == null && message == null && at === '') return null;

  return {
    id: String(record.id ?? `alert-${index}`),
    title,
    message,
    at,
    dateKey,
    read: readStatusOf(record),
    color: AVATAR_COLORS[index % AVATAR_COLORS.length],
  };
}
