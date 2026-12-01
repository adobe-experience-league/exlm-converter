/**
 * EXLM-6362: docs schema dateCreated / datePublished from real create/publish
 * sources; dateModified keeps last-update / git.updated (content-body follow-up).
 * Run: node --test test/docs-schema-dates-EXLM-6362.test.js
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { extractCommonMetadata } from '../src/converter/modules/schemas/schema-helpers.js';
import { buildArticleSchema } from '../src/converter/modules/schemas/builders/article-schema.js';
import { createMetaData } from '../src/converter/modules/utils/metadata-util.js';
import { getMetadata } from '../src/converter/modules/utils/dom-utils.js';
import { DOCPAGETYPE } from '../src/common/utils/doc-page-types.js';
import {
  applyDocsDateMetas,
  resolveDocsDateMetas,
  toSchemaTimeMeta,
} from '../src/converter/modules/utils/docs-schema-dates.js';
import { docsDateMetasFromArticleSearch } from '../src/converter/renderers/render-doc.js';

const DOCS_PATH = '/en/docs/analytics/components/dimensions/overview';

const docFrom = (head = '') =>
  new JSDOM(`<!DOCTYPE html><html><head>${head}</head><body></body></html>`)
    .window.document;

describe('EXLM-6362 docs schema dates', () => {
  it('toSchemaTimeMeta parses ISO and KCS US timestamps', () => {
    assert.equal(
      toSchemaTimeMeta('2020-03-25T23:55:04.000Z'),
      '2020-03-25T23:55:04.000Z',
    );
    assert.equal(toSchemaTimeMeta('not-a-date'), '');
    assert.equal(
      toSchemaTimeMeta('6/26/2026 5:25:55 PM'),
      '2026-06-26T17:25:55.000Z',
    );
  });

  it('resolveDocsDateMetas prefers KCS create/publish over git', () => {
    const metas = resolveDocsDateMetas({
      git: {
        created: '2026-07-17T20:29:13.000Z',
        updated: '2026-08-18T15:25:30.153Z',
      },
      frontmatter: {
        'article-created-date': '6/26/2026 5:25:55 PM',
        'article-published-date': '7/17/2026 8:29:10 PM',
      },
    });
    assert.equal(metas.createdTime, '2026-06-26T17:25:55.000Z');
    assert.equal(metas.publishedTime, '2026-07-17T20:29:10.000Z');
    assert.equal(metas.lastUpdate, '2026-08-18T15:25:30.153Z');
  });

  it('resolveDocsDateMetas uses git.created for publish when KCS missing', () => {
    const metas = resolveDocsDateMetas({
      git: {
        created: '2020-03-25T23:55:04.000Z',
        updated: '2026-10-21T21:06:46.000Z',
      },
      frontmatter: { title: 'Sample' },
    });
    assert.equal(metas.createdTime, '2020-03-25T23:55:04.000Z');
    assert.equal(metas.publishedTime, '2020-03-25T23:55:04.000Z');
    assert.equal(metas.lastUpdate, '2026-10-21T21:06:46.000Z');
  });

  it('applyDocsDateMetas drives schema create ≠ publish ≠ modified', () => {
    const document = docFrom(
      `<link rel="canonical" href="https://experienceleague.adobe.com${DOCS_PATH}">
       <meta name="title" content="Sample Doc">
       <meta name="description" content="Docs description.">`,
    );
    applyDocsDateMetas(document, {
      createdTime: '2020-03-25T23:55:04.000Z',
      publishedTime: '2020-03-25T23:55:04.000Z',
      lastUpdate: '2026-10-21T21:06:46.000Z',
    });
    const schema = buildArticleSchema(document, DOCS_PATH);
    assert.equal(schema.dateCreated, '2020-03-25');
    assert.equal(schema.datePublished, '2020-03-25');
    assert.equal(schema.dateModified, '2026-10-21');
    const { datePublished, dateModified } = extractCommonMetadata(
      document,
      DOCS_PATH,
    );
    assert.notEqual(datePublished, dateModified);
  });

  it('createMetaData sets published-time from git.created (not last-update)', () => {
    const document = docFrom(
      `<link rel="canonical" href="https://experienceleague.adobe.com${DOCS_PATH}">
       <meta name="title" content="Sample Doc">`,
    );
    createMetaData(
      document,
      { title: 'Sample Doc', 'last-update': '2026-10-21T21:06:46.000Z' },
      {
        git: {
          created: '2020-03-25T23:55:04.000Z',
          updated: '2026-10-21T21:06:46.000Z',
        },
        id: 'doc-1',
      },
      DOCPAGETYPE.DOC_ARTICLE,
      [],
    );
    assert.equal(
      getMetadata(document, 'created-time'),
      '2020-03-25T23:55:04.000Z',
    );
    assert.equal(
      getMetadata(document, 'published-time'),
      '2020-03-25T23:55:04.000Z',
    );
    assert.equal(
      getMetadata(document, 'last-update'),
      '2026-10-21T21:06:46.000Z',
    );
    const schema = buildArticleSchema(document, DOCS_PATH);
    assert.equal(schema.dateCreated, '2020-03-25');
    assert.equal(schema.datePublished, '2020-03-25');
    assert.equal(schema.dateModified, '2026-10-21');
  });

  it('docsDateMetasFromArticleSearch reads frontmatter + git from V2 payload', () => {
    const metas = docsDateMetasFromArticleSearch(
      {
        data: {
          path: DOCS_PATH,
          git: {
            created: '2026-07-17T20:29:13.000Z',
            updated: '2026-08-18T15:25:30.153Z',
          },
          frontmatter: {
            'article-created-date': '6/26/2026 5:25:55 PM',
            'article-published-date': '7/17/2026 8:29:10 PM',
          },
        },
      },
      DOCS_PATH,
    );
    assert.equal(metas.createdTime, '2026-06-26T17:25:55.000Z');
    assert.equal(metas.publishedTime, '2026-07-17T20:29:10.000Z');
    assert.equal(metas.lastUpdate, '2026-08-18T15:25:30.153Z');
  });

  it('docsDateMetasFromArticleSearch also reads FullMeta when frontmatter lacks dates', () => {
    const metas = docsDateMetasFromArticleSearch(
      {
        data: {
          path: DOCS_PATH,
          git: {
            created: '2026-07-17T20:29:13.000Z',
            updated: '2026-08-18T15:25:30.153Z',
          },
          frontmatter: { title: 'KCS' },
          FullMeta: {
            'article-created-date': '6/26/2026 5:25:55 PM',
            'article-published-date': '7/17/2026 8:29:10 PM',
          },
        },
      },
      DOCS_PATH,
    );
    assert.equal(metas.createdTime, '2026-06-26T17:25:55.000Z');
    assert.equal(metas.publishedTime, '2026-07-17T20:29:10.000Z');
  });
});
