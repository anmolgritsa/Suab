/**
 * sosAlertRows.js — pure mapping for the supervisor SOS (emergency alerts)
 * screen. Turns the records returned by GET /supervisor/emergency-alerts
 * (utils/supervisorApi.js → fetchEmergencyAlerts) into the card rows and
 * date-wise groups the screen renders.
 *
 * Kept free of React/JSX so plain-node tests can exercise the exact data
 * path — response record → row → date groups — without a browser (the same
 * seam tests/sos-alerts.test.mjs uses for the data layer).
 *
 * Shape of one API record (see fetchEmergencyAlerts):
 *   { id, emergency_type ('accident'|'medical'|'fire'|'other'), latitude,
 *     longitude, status ('active'|'acknowledged'|'resolved'), created_at,
 *     labour_name, employee_code, phone,
 *     current_assignment: { title, machine_number, … } | null }
 */

// Avatar accent colors, cycled across the cards (coral first — SOS is the
// emergency screen; the same soft palette the other supervisor screens use).
export const AVATAR_COLORS = ['coral', 'amber', 'purple', 'blue', 'green'];

// emergency_type → its i18n label key (unknown types fall back to 'other').
export const TYPE_KEYS = {
  accident: 'sosTypeAccident',
  medical: 'sosTypeMedical',
  fire: 'sosTypeFire',
  other: 'sosTypeOther',
};

// An ISO timestamp → its LOCAL day as 'YYYY-MM-DD' (null when unparseable).
export function dayKeyOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// An ISO timestamp → a short local time like '2:45 PM' (null when unparseable).
export function timeOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
}

// The alert's coordinates → a Google Maps link the supervisor can open to
// locate the labourer (null when the alert was raised without GPS).
export function mapsUrl(record) {
  if (record?.latitude == null || record?.longitude == null) return null;
  return `https://www.google.com/maps?q=${record.latitude},${record.longitude}`;
}

/**
 * One API emergency alert → a card row. Defensive: a record missing its
 * labour/assignment details still renders with '—' placeholders; a
 * non-object record is skipped (returns null). Only the REQUIRED fields
 * are kept — company/labour profile ids, acknowledged/resolved-by ids and
 * timestamps are not displayed.
 */
export function toRow(record, index) {
  if (!record || typeof record !== 'object') return null;
  return {
    id: String(record.id ?? `sos-${index}`),
    name: record.labour_name || '—',
    code: record.employee_code || '',
    emergencyType: record.emergency_type || 'other',
    machineNumber: record.current_assignment?.machine_number || null,
    jobTitle: record.current_assignment?.title || null,
    // The API documents no free-text message today, but a future/extended
    // response may carry one — shown when present, never required.
    message: record.message ?? record.description ?? null,
    mapUrl: mapsUrl(record),
    at: timeOf(record.created_at) ?? '',
    dateKey: dayKeyOf(record.created_at),
    status: record.status ?? 'active',
    color: AVATAR_COLORS[index % AVATAR_COLORS.length],
  };
}

// The rows grouped date-wise, newest date first; within a date, newest
// alert first (the API sends newest first — the sort keeps that guarantee).
// The 'unknown' group (an unparseable created_at) always trails — a plain
// descending sort would put it first (letters collate after digits).
export function groupRows(rows) {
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

// '2026-11-09' → 'Mon, Nov 9' — a date group's heading (the same helper the
// Labour Updates feed uses for its date headings). An unparseable key (the
// 'unknown' group) is shown as-is.
export function formatDateHeading(dateKey) {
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
export function initials(name) {
  return String(name ?? '')
    .split(' ')
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
