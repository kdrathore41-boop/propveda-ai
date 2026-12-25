'use strict';
const { buildWhere, searchAbpasArcgisProperties, MAX_RESULTS, MAX_PAGES } = require('./abpas-property-search');
const checks = [];
const where = buildWhere({ area: 'BARELA', colony: 'NIRVANA', plotno: null, wardno: '10' });
checks.push(['area and supplied filters are constrained to the fixed district and ULB', where.includes("dist_cd='451'") && where.includes("ulb_cd='0429'") && where.includes("UPPER(colony) LIKE '%NIRVANA%'") && where.includes("wardno='10'")]);
checks.push(['unsupported areas and unfiltered broad searches are rejected', (() => { try { buildWhere({ area: 'OTHER', colony: 'X' }); return false; } catch (e) { return e.message === 'AREA_REQUIRED_OR_UNSUPPORTED'; } })() && (() => { try { buildWhere({ area: 'BARELA' }); return false; } catch (e) { return e.message === 'SEARCH_FILTER_REQUIRED'; } })()]);
checks.push(['search result limit is bounded', MAX_RESULTS === 25]);
(async () => {
  let requested;
  const result = await searchAbpasArcgisProperties({
    area: 'KATANGI',
    plotno: 'A-12',
    fetchImpl: async url => {
      requested = new URL(url);
      return { ok: true, url: requested.toString(), json: async () => ({ features: [{ attributes: { objectid: 7, plotno: 'A-12', colony: 'TEST' } }], exceededTransferLimit: true }) };
    }
  });
  checks.push(['search uses read-only query, fixed fields, no geometry and bounded results', result.ok && requested.searchParams.get('returnGeometry') === 'false' && requested.searchParams.get('resultRecordCount') === '25' && requested.searchParams.get('outFields').includes('plotno') && requested.searchParams.get('where').includes("ulb_cd='0435'")]);
  checks.push(['search returns only ArcGIS attribute records with source and evidence caveat', result.ok && result.count === 1 && result.records[0].plotno === 'A-12' && result.sourceKey === 'MP_ABPAS_ARCGIS' && result.note.includes('do not establish title')]);
  checks.push(['first page exposes a bounded continuation only when ArcGIS reports more records', result.ok && result.page === 1 && result.nextPage === 2 && result.hasMore === true && result.pageLimitReached === false]);
  let pageTwoUrl;
  const pageTwo = await searchAbpasArcgisProperties({ area: 'BARELA', colony: 'Nirvana', page: 2, fetchImpl: async url => { pageTwoUrl = new URL(url); return { ok: true, url: pageTwoUrl.toString(), json: async () => ({ features: [{ attributes: { objectid: 8 } }], exceededTransferLimit: false }) }; } });
  checks.push(['page two requests the next stable 25-record offset', pageTwo.ok && pageTwo.page === 2 && pageTwo.nextPage === null && pageTwo.hasMore === false && pageTwoUrl.searchParams.get('resultOffset') === '25' && pageTwoUrl.searchParams.get('orderByFields') === 'objectid ASC']);
  const invalidPage = await searchAbpasArcgisProperties({ area: 'BARELA', colony: 'Nirvana', page: 21 });
  checks.push(['pagination rejects pages outside the fixed 20-page bound', MAX_PAGES === 20 && !invalidPage.ok && invalidPage.status === 400 && invalidPage.errorCode === 'INVALID_PAGE']);
  const invalid = await searchAbpasArcgisProperties({ area: 'BARELA' });
  checks.push(['empty searches return a client error and no records', !invalid.ok && invalid.status === 400 && invalid.records.length === 0]);
  let pass = 0;
  for (const [name, ok] of checks) { console.log((ok ? 'PASS: ' : 'FAIL: ') + name); if (ok) pass++; }
  console.log('ABPAS public property search tests: ' + pass + '/' + checks.length + ' PASS');
  if (pass !== checks.length) process.exit(1);
})().catch(error => { console.error(error); process.exit(1); });
