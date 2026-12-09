/**
 * Parse KCS front-matter timestamps like "6/26/2026 5:25:55 PM" as UTC
 * (wall-clock as authored, not the converter host timezone).
 * @param {string} raw
 * @returns {Date|null}
 */
export const parseKcsUsDate = (raw) => {
  const match = raw.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM))?$/i,
  );
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  let hour = match[4] != null ? Number(match[4]) : 0;
  const minute = match[5] != null ? Number(match[5]) : 0;
  const second = match[6] != null ? Number(match[6]) : 0;
  const ampm = match[7] ? match[7].toUpperCase() : null;
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Normalize docs date strings to UTC ISO for schema meta tags.
 * Accepts ISO (with/without Z) and KCS front-matter forms like
 * "6/26/2026 5:25:55 PM". Fail-open: unparseable → ''.
 *
 * @param {unknown} value
 * @returns {string}
 */
export const toSchemaTimeMeta = (value) => {
  if (value == null || value === '') return '';
  const raw = String(value).trim();
  if (!raw) return '';

  let date;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    date =
      raw.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(raw)
        ? new Date(raw)
        : new Date(`${raw}Z`);
  } else {
    date = parseKcsUsDate(raw) || new Date(raw);
  }

  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};
