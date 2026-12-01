import { getMetadata, setMetadata } from './dom-utils.js';

/**
 * EXLM-6362: Normalize docs date strings to UTC ISO for schema meta tags.
 * Accepts ISO (with/without Z) and KCS front-matter forms like
 * "6/26/2026 5:25:55 PM". Fail-open: unparseable → ''.
 *
 * @param {unknown} value
 * @returns {string}
 */
/**
 * Parse KCS front-matter timestamps like "6/26/2026 5:25:55 PM" as UTC
 * (wall-clock as authored, not the converter host timezone).
 * @param {string} raw
 * @returns {Date|null}
 */
const parseKcsUsDate = (raw) => {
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

/** @deprecated Prefer toSchemaTimeMeta — kept for EXLM-6191-1 call sites. */
export const toCreatedTimeMeta = toSchemaTimeMeta;

/**
 * Resolve docs schema date metas from articles API fields.
 *
 * - dateCreated ← article-created-date (KCS) || git.created
 * - datePublished ← article-published-date (KCS) || git.created
 *   (never last-update — that made old pages look newly published)
 * - dateModified ← existing last-update || git.updated
 *   (still file-touch until content API exposes last body change; do not omit)
 *
 * @param {{ git?: object, frontmatter?: object, fullMeta?: object }} sources
 * @returns {{ createdTime: string, publishedTime: string, lastUpdate: string }}
 */
export const resolveDocsDateMetas = ({
  git = {},
  frontmatter = {},
  fullMeta = {},
} = {}) => {
  const fm =
    frontmatter &&
    typeof frontmatter === 'object' &&
    !Array.isArray(frontmatter)
      ? frontmatter
      : {};
  const meta =
    fullMeta && typeof fullMeta === 'object' && !Array.isArray(fullMeta)
      ? fullMeta
      : {};

  const kcsCreated = toSchemaTimeMeta(
    fm['article-created-date'] ?? meta['article-created-date'],
  );
  const kcsPublished = toSchemaTimeMeta(
    fm['article-published-date'] ?? meta['article-published-date'],
  );
  const gitCreated = toSchemaTimeMeta(git?.created);
  const gitUpdated = toSchemaTimeMeta(git?.updated);
  const existingLastUpdate = toSchemaTimeMeta(
    meta['last-update'] ?? fm['last-update'],
  );

  return {
    createdTime: kcsCreated || gitCreated,
    publishedTime: kcsPublished || gitCreated,
    lastUpdate: existingLastUpdate || gitUpdated,
  };
};

/**
 * Upsert docs schema date metas onto the document head.
 * Fail-open: only writes parseable values. Does not replace a valid last-update.
 *
 * @param {Document} document
 * @param {{ createdTime?: string, publishedTime?: string, lastUpdate?: string }} metas
 */
export const applyDocsDateMetas = (document, metas = {}) => {
  const { createdTime, publishedTime, lastUpdate } = metas;
  if (createdTime) setMetadata(document, 'created-time', createdTime);
  if (publishedTime) setMetadata(document, 'published-time', publishedTime);
  if (lastUpdate) {
    const existing = getMetadata(document, 'last-update');
    const existingMs = existing ? new Date(existing).getTime() : NaN;
    // Epoch placeholder (new Date(1)) and missing/invalid → replace.
    const existingOk = !Number.isNaN(existingMs) && existingMs > 1000;
    if (!existingOk) setMetadata(document, 'last-update', lastUpdate);
  }
};
