import { getMetadata, setMetadata } from './dom-utils.js';
import { toSchemaTimeMeta } from './date-utils.js';

export { parseKcsUsDate, toSchemaTimeMeta } from './date-utils.js';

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
