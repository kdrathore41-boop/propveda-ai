'use strict';

const assert = require('assert');
const { fetchAbpasArcgisDataAudit, AUDIT_FIELDS, TARGET_ULBS, SERVICE_URL } = require('./abpas-arcgis-data-audit');

function fakeResponse(attributes, options = {}) {
  return {
    ok: options.ok !== false,
    status: options.status || 200,
    url: options.url || SERVICE_URL,
    text: async () => JSON.stringify(options.payload || { features: [{ attributes }] })
  };
}

(async () => {
  const calls = [];
  const success = await fetchAbpasArcgisDataAudit({
    now: () => new Date('2026-12-25T00:00:00.000Z'),
    fetchImpl: async url => {
      calls.push(new URL(url));
      const parsed = new URL(url);
      const ulb = parsed.searchParams.get('where').includes("0429") ? '0429' : '0435';
      const attributes = { record_count: ulb === '0429' ? 325 : 166 };
      for (const field of AUDIT_FIELDS) attributes['non_null_' + field] = ulb === '0429' ? 300 : 150;
      return fakeResponse(attributes);
    }
  });
  assert.strictEqual(success.ok, true);
  assert.strictEqual(success.totalRecords, 491);
  assert.deepStrictEqual(success.areas.map(x => x.ulbCode), TARGET_ULBS.map(x => x.ulbCode));
  assert.strictEqual(success.areas[0].completeness.plotarea.populated, 300);
  assert.strictEqual(success.areas[0].completeness.plotarea.missing, 25);
  assert.strictEqual(success.areas[0].completeness.plotarea.coveragePercent, 92.31);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls.every(url => url.origin === new URL(SERVICE_URL).origin), true);
  assert.strictEqual(calls.every(url => url.searchParams.get('returnGeometry') === 'false'), true);
  assert.strictEqual(calls.every(url => url.searchParams.has('outStatistics')), true);

  const redirect = await fetchAbpasArcgisDataAudit({
    fetchImpl: async () => fakeResponse({}, { url: 'https://example.com/redirect' })
  });
  assert.strictEqual(redirect.ok, false);
  assert.strictEqual(redirect.errorCode, 'ARCGIS_REDIRECT_ORIGIN_REJECTED');

  const apiError = await fetchAbpasArcgisDataAudit({
    fetchImpl: async () => fakeResponse({}, { payload: { error: { code: 400 } } })
  });
  assert.strictEqual(apiError.ok, false);
  assert.strictEqual(apiError.errorCode, 'ARCGIS_QUERY_ERROR');

  const oversized = await fetchAbpasArcgisDataAudit({
    fetchImpl: async () => ({ ok: true, status: 200, url: SERVICE_URL, text: async () => 'x'.repeat(70000) })
  });
  assert.strictEqual(oversized.ok, false);
  assert.strictEqual(oversized.errorCode, 'ARCGIS_RESPONSE_TOO_LARGE');

  console.log('ABPAS ArcGIS aggregate audit tests: 4/4 PASS');
})().catch(error => { console.error(error); process.exit(1); });
