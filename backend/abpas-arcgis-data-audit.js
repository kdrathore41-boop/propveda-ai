'use strict';

const SERVICE_URL = 'https://urbangis.mp.gov.in/server/rest/services/temp_n/abpas_property_mview/FeatureServer/2/query';
const DISTRICT_CODE = '451';
const TARGET_ULBS = Object.freeze([
  { key: 'BARELA', ulbCode: '0429' },
  { key: 'KATANGI', ulbCode: '0435' }
]);
const AUDIT_FIELDS = Object.freeze([
  'colony', 'wardno', 'plotno', 'plotarea', 'plotarea_sqft',
  'plotwidth', 'plotdepth', 'landusename', 'landsubusename',
  'colonytype', 'sanctionno', 'signeddate', 'builtuparea',
  'builtuparea_sqft', 'nooffloors', 'buildingheight',
  'frontmos', 'rearmos', 'side1mos', 'side2mos'
]);
const MAX_RESPONSE_BYTES = 64 * 1024;

async function readJsonBounded(response, maxBytes = MAX_RESPONSE_BYTES) {
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('ARCGIS_RESPONSE_TOO_LARGE');
  try { return JSON.parse(text); } catch { throw new Error('ARCGIS_INVALID_JSON'); }
}

function buildStatistics() {
  return [
    { statisticType: 'count', onStatisticField: 'objectid', outStatisticFieldName: 'record_count' },
    ...AUDIT_FIELDS.map(field => ({
      statisticType: 'count',
      onStatisticField: field,
      outStatisticFieldName: 'non_null_' + field
    }))
  ];
}

async function queryUlbAudit(ulb, fetchImpl) {
  const url = new URL(SERVICE_URL);
  url.searchParams.set('where', "dist_cd='" + DISTRICT_CODE + "' AND ulb_cd='" + ulb.ulbCode + "'");
  url.searchParams.set('outStatistics', JSON.stringify(buildStatistics()));
  url.searchParams.set('returnGeometry', 'false');
  url.searchParams.set('f', 'json');

  const response = await fetchImpl(url.toString(), {
    method: 'GET',
    redirect: 'follow',
    headers: { accept: 'application/json', 'user-agent': 'NarmadaXAI-read-only-audit/1.0' },
    signal: AbortSignal.timeout(10000)
  });
  const finalUrl = response.url || url.toString();
  if (new URL(finalUrl).origin !== new URL(SERVICE_URL).origin) throw new Error('ARCGIS_REDIRECT_ORIGIN_REJECTED');
  if (!response.ok) throw new Error('ARCGIS_HTTP_' + response.status);
  const payload = await readJsonBounded(response);
  if (payload.error) throw new Error('ARCGIS_QUERY_ERROR');
  const attributes = payload.features?.[0]?.attributes;
  if (!attributes || typeof attributes !== 'object') throw new Error('ARCGIS_STATISTICS_MISSING');
  const recordCount = Number(attributes.record_count);
  if (!Number.isFinite(recordCount) || recordCount < 0) throw new Error('ARCGIS_COUNT_INVALID');

  const completeness = {};
  for (const field of AUDIT_FIELDS) {
    const count = Number(attributes['non_null_' + field]);
    completeness[field] = Number.isFinite(count) ? {
      populated: count,
      missing: Math.max(0, recordCount - count),
      coveragePercent: recordCount ? Math.round((count / recordCount) * 10000) / 100 : 0
    } : { populated: null, missing: null, coveragePercent: null };
  }
  return { area: ulb.key, ulbCode: ulb.ulbCode, recordCount, completeness };
}

async function fetchAbpasArcgisDataAudit({ fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  const checkedAt = now().toISOString();
  if (typeof fetchImpl !== 'function') {
    return { ok: false, sourceKey: 'MP_ABPAS_ARCGIS', checkedAt, mode: 'READ_ONLY_AGGREGATE_AUDIT', errorCode: 'FETCH_UNAVAILABLE' };
  }
  try {
    const areas = [];
    for (const ulb of TARGET_ULBS) areas.push(await queryUlbAudit(ulb, fetchImpl));
    return {
      ok: true,
      sourceKey: 'MP_ABPAS_ARCGIS',
      sourceUrl: SERVICE_URL,
      checkedAt,
      mode: 'READ_ONLY_AGGREGATE_AUDIT',
      districtCode: DISTRICT_CODE,
      areas,
      totalRecords: areas.reduce((sum, area) => sum + area.recordCount, 0),
      privacy: 'Aggregate field-completeness counts only; no plot identifiers, owner details, or individual property records are returned.',
      note: 'Counts describe the queried public ABPAS table snapshot. Missing values are unknown, not negative findings; this audit does not verify title, ownership, legality, or current approval status.'
    };
  } catch (error) {
    const code = String(error?.message || 'UNKNOWN_ERROR').slice(0, 80);
    return {
      ok: false,
      sourceKey: 'MP_ABPAS_ARCGIS',
      checkedAt,
      mode: 'READ_ONLY_AGGREGATE_AUDIT',
      errorCode: code,
      note: 'The read-only aggregate audit did not complete. No property records were returned.'
    };
  }
}

module.exports = {
  SERVICE_URL, DISTRICT_CODE, TARGET_ULBS, AUDIT_FIELDS,
  buildStatistics, queryUlbAudit, fetchAbpasArcgisDataAudit
};
