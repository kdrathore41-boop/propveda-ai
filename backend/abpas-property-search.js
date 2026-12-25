'use strict';

const SERVICE_URL = 'https://urbangis.mp.gov.in/server/rest/services/temp_n/abpas_property_mview/FeatureServer/2/query';
const AREAS = Object.freeze({
  BARELA: '0429',
  KATANGI: '0435'
});
const OUT_FIELDS = Object.freeze([
  'objectid', 'colony', 'wardno', 'plotno', 'plotarea', 'plotarea_sqft',
  'plotwidth', 'plotdepth', 'landusename', 'landsubusename', 'colonytype',
  'sanctionno', 'signeddate', 'builtuparea', 'builtuparea_sqft',
  'nooffloors', 'buildingheight', 'frontmos', 'rearmos', 'side1mos', 'side2mos'
]);
const MAX_RESULTS = 25;
const MAX_PAGES = 20;

function cleanText(value, maxLength = 80) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text || text.length > maxLength || !/^[\p{L}\p{N} ._/-]+$/u.test(text)) {
    throw new Error('INVALID_SEARCH_FILTER');
  }
  return text;
}

function buildWhere({ area, colony, plotno, wardno }) {
  const key = String(area || '').trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(AREAS, key)) throw new Error('AREA_REQUIRED_OR_UNSUPPORTED');
  const clauses = ["dist_cd='451'", "ulb_cd='" + AREAS[key] + "'"];
  if (colony) clauses.push("UPPER(colony) LIKE '%" + colony.toUpperCase().replace(/'/g, "''") + "%'");
  if (plotno) clauses.push("UPPER(plotno)='" + plotno.toUpperCase().replace(/'/g, "''") + "'");
  if (wardno) clauses.push("wardno='" + wardno.replace(/'/g, "''") + "'");
  if (!colony && !plotno && !wardno) throw new Error('SEARCH_FILTER_REQUIRED');
  return clauses.join(' AND ');
}

async function searchAbpasArcgisProperties({ area, colony, plotno, wardno, page = 1, fetchImpl = globalThis.fetch } = {}) {
  let filters;
  try {
    filters = {
      area: String(area || '').trim().toUpperCase(),
      colony: cleanText(colony),
      plotno: cleanText(plotno),
      wardno: cleanText(wardno, 12)
    };
    if (filters.wardno && !/^\d+$/.test(filters.wardno)) throw new Error('INVALID_SEARCH_FILTER');
    const pageText = String(page == null || page === '' ? 1 : page);
    if (!/^[1-9]\d*$/.test(pageText) || Number(pageText) > MAX_PAGES) throw new Error('INVALID_PAGE');
    const pageNumber = Number(pageText);
    const resultOffset = (pageNumber - 1) * MAX_RESULTS;
    const where = buildWhere(filters);
    if (typeof fetchImpl !== 'function') throw new Error('FETCH_UNAVAILABLE');
    const url = new URL(SERVICE_URL);
    url.searchParams.set('where', where);
    url.searchParams.set('outFields', OUT_FIELDS.join(','));
    url.searchParams.set('returnGeometry', 'false');
    url.searchParams.set('orderByFields', 'objectid ASC');
    url.searchParams.set('resultRecordCount', String(MAX_RESULTS));
    url.searchParams.set('resultOffset', String(resultOffset));
    url.searchParams.set('f', 'json');
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: { accept: 'application/json', 'user-agent': 'NarmadaXAI-read-only-property-search/1.0' },
      signal: AbortSignal.timeout(10000)
    });
    const finalUrl = response.url || url.toString();
    if (new URL(finalUrl).origin !== new URL(SERVICE_URL).origin) throw new Error('ARCGIS_REDIRECT_ORIGIN_REJECTED');
    if (!response.ok) throw new Error('ARCGIS_HTTP_' + response.status);
    const payload = await response.json();
    if (payload.error) throw new Error('ARCGIS_QUERY_ERROR');
    const records = Array.isArray(payload.features) ? payload.features.map(feature => feature.attributes || {}) : [];
    return {
      ok: true,
      sourceKey: 'MP_ABPAS_ARCGIS',
      sourceUrl: SERVICE_URL,
      checkedAt: new Date().toISOString(),
      mode: 'READ_ONLY_PUBLIC_RECORD_SEARCH',
      area: filters.area,
      filters: { colony: filters.colony, plotno: filters.plotno, wardno: filters.wardno },
      count: records.length,
      maxResults: MAX_RESULTS,
      page: pageNumber,
      nextPage: payload.exceededTransferLimit && pageNumber < MAX_PAGES ? pageNumber + 1 : null,
      hasMore: Boolean(payload.exceededTransferLimit),
      pageLimitReached: Boolean(payload.exceededTransferLimit) && pageNumber >= MAX_PAGES,
      exceededTransferLimit: Boolean(payload.exceededTransferLimit),
      records,
      note: 'Public ABPAS planning-table records only. These records do not establish title, ownership, legality, or current approval status. Missing values remain unknown, not negative findings.'
    };
  } catch (error) {
    const code = String(error?.message || 'UNKNOWN_ERROR').slice(0, 80);
    const status = ['AREA_REQUIRED_OR_UNSUPPORTED', 'SEARCH_FILTER_REQUIRED', 'INVALID_SEARCH_FILTER', 'INVALID_PAGE'].includes(code) ? 400 : 502;
    return {
      ok: false,
      status,
      sourceKey: 'MP_ABPAS_ARCGIS',
      mode: 'READ_ONLY_PUBLIC_RECORD_SEARCH',
      errorCode: code,
      records: [],
      note: 'No property record was returned.'
    };
  }
}

module.exports = { SERVICE_URL, AREAS, OUT_FIELDS, MAX_RESULTS, MAX_PAGES, buildWhere, searchAbpasArcgisProperties };
