import Logger from '@adobe/aio-lib-core-logging';
import jsdom from 'jsdom';
import { createDefaultExlClient } from '../modules/ExlClient.js';
import md2html from '../modules/ExlMd2Html.js';
import { removeExtension } from '../modules/utils/path-utils.js';
import { DOCPAGETYPE } from '../../common/utils/doc-page-types.js';
import {
  matchAnyPath,
  matchDocsPath,
} from '../modules/utils/path-match-utils.js';
import { createDefaultExlClientV2 } from '../modules/ExlClientV2.js';
import { paramMemoryStore } from '../modules/utils/param-memory-store.js';
import { isHTML } from '../modules/utils/media-utils.js';
import {
  applyDocsDateMetas,
  resolveDocsDateMetas,
  toCreatedTimeMeta,
  toSchemaTimeMeta,
} from '../modules/utils/docs-schema-dates.js';

export const aioLogger = Logger('render-doc');
export { toCreatedTimeMeta, toSchemaTimeMeta };

const normalizeArticlePath = (value = '') =>
  String(value || '').replace(/\/+$/, '');

/** Prefer the row matching `path`; otherwise first list item or object payload. */
export const articleFromSearchPayload = (payload, path = '') => {
  const data = payload?.data;
  const wanted = normalizeArticlePath(path);
  if (Array.isArray(data)) {
    if (wanted) {
      const match = data.find(
        (row) => normalizeArticlePath(row?.path) === wanted,
      );
      if (match) return match;
      // Path-scoped search often returns one row with a slightly different path string.
      return data.length === 1 ? data[0] : null;
    }
    return data[0] || null;
  }
  return data || null;
};

/** Pull git.created from articles/search JSON (object or list payload). */
export const gitCreatedFromArticleSearch = (payload, path = '') => {
  const item = articleFromSearchPayload(payload, path);
  return toSchemaTimeMeta(item?.git?.created);
};

/**
 * EXLM-6362: created / published / last-update metas from V2 article JSON.
 * @param {object} payload
 * @param {string} path
 */
export const docsDateMetasFromArticleSearch = (payload, path = '') => {
  const item = articleFromSearchPayload(payload, path);
  if (!item) {
    return { createdTime: '', publishedTime: '', lastUpdate: '' };
  }
  return resolveDocsDateMetas({
    git: item.git,
    frontmatter: item.frontmatter,
    // Parity with V1 createMetaData — some payloads keep dates on FullMeta.
    fullMeta: item.FullMeta || item.fullMeta || item.meta,
  });
};

/** HTML body from articles/search JSON transformedContent (text/html). */
export const htmlFromArticleSearch = (payload, path = '') => {
  const item = articleFromSearchPayload(payload, path);
  const blocks = item?.transformedContent;
  if (!Array.isArray(blocks)) return '';
  const htmlBlock = blocks.find(
    (block) => isHTML(block?.contentType) && block?.raw,
  );
  return htmlBlock?.raw ? String(htmlBlock.raw) : '';
};

const withDocsDateMetas = (html, metas) => {
  if (!metas?.createdTime && !metas?.publishedTime && !metas?.lastUpdate) {
    return html;
  }
  const dom = new jsdom.JSDOM(html);
  applyDocsDateMetas(dom.window.document, metas);
  return dom.serialize();
};

async function renderDocV1({ path, lang, solution, docRelPath }) {
  // construct the path in the articles API
  let apiArticlePath = `/docs/${solution}/${docRelPath.join('/')}`;
  const regex = /\.[0-9a-z]+$/i; // Regular expression to match file extensions

  if (regex.test(apiArticlePath)) {
    apiArticlePath = removeExtension(apiArticlePath);
  }

  const defaultExlClient = await createDefaultExlClient();
  const response = await defaultExlClient.getArticlesByPath(
    apiArticlePath,
    lang,
  );

  const article = response?.data?.find((d) => d.FullMeta && d.FullBody);

  if (article) {
    const md = article.FullBody;
    const meta = article.FullMeta;
    const { convertedHtml, originalHtml } = await md2html({
      mdString: md,
      meta,
      data: article,
      pageType: DOCPAGETYPE.DOC_ARTICLE,
      reqLang: lang,
      path,
    });
    return {
      body: convertedHtml,
      headers: {
        'Content-Type': 'text/html',
      },
      md,
      original: originalHtml,
    };
  }
  return {
    error: new Error(`No Page found for: ${path}`),
  };
}

async function renderDocV2({ path, lang, authorization }) {
  const defaultExlClientv2 = await createDefaultExlClientV2();
  const authHeaders = {
    headers: {
      ...(authorization && { authorization }),
    },
  };

  let docsDateMetas = {
    createdTime: '',
    publishedTime: '',
    lastUpdate: '',
  };
  let htmlFromJson = '';

  // Prefer one JSON fetch: HTML + create/publish/update metas for schema.
  try {
    const docJsonResponse = await defaultExlClientv2.getArticleJsonByPath(
      path,
      lang,
      authHeaders,
    );
    if (docJsonResponse.ok) {
      const payload = await docJsonResponse.json();
      docsDateMetas = docsDateMetasFromArticleSearch(payload, path);
      htmlFromJson = htmlFromArticleSearch(payload, path);
    }
  } catch (error) {
    aioLogger.warn(`Failed to fetch docs v2 article JSON: path=${path}`, error);
  }

  if (htmlFromJson) {
    const html = withDocsDateMetas(htmlFromJson, docsDateMetas);
    return {
      body: html,
      headers: {
        'Content-Type': 'text/html',
      },
      md: '',
      original: html,
    };
  }

  const docHtmlResponse = await defaultExlClientv2.getArticleHtmlByPath(
    path,
    lang,
    authHeaders,
  );

  if (!docHtmlResponse.ok) {
    const errorBody = await docHtmlResponse.text().catch(() => '');
    aioLogger.error(
      `Failed to fetch doc HTML: path=${path} lang=${lang} url=${docHtmlResponse.url} status=${docHtmlResponse.status} statusText=${docHtmlResponse.statusText} body=${errorBody}`,
    );
    return {
      statusCode: docHtmlResponse.status,
      error: new Error(
        `Failed to fetch doc HTML: ${docHtmlResponse.statusText}`,
      ),
    };
  }

  // Keep date metas from the JSON attempt when falling back to HTML Accept.
  const html = withDocsDateMetas(await docHtmlResponse.text(), docsDateMetas);
  return {
    body: html,
    headers: {
      'Content-Type': 'text/html',
    },
    md: '',
    original: html,
  };
}

export const matchDocsV2Path = (path) => {
  const v2Paths = paramMemoryStore.get()?.v2Paths?.split(',') || [];
  return matchAnyPath(path, v2Paths);
};

/**
 * handles a markdown doc path
 */
export default async function renderDoc(path, authorization) {
  const {
    params: { lang, solution, docRelPath },
  } = matchDocsPath(path);

  // feature flag on, and path is in the v2 paths, use the v2 renderer
  if (paramMemoryStore.hasFeatureFlag('docs-v2') && matchDocsV2Path(path)) {
    return renderDocV2({ path, lang, authorization });
  }
  return renderDocV1({ path, lang, solution, docRelPath });
}
