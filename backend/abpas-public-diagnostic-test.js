'use strict';

const assert = require('assert');
const { fetchAbpasPublicDiagnostic, ABPAS_URL } = require('./abpas-public-diagnostic');

function fakeResponse({ status = 200, body = '', contentType = 'text/html; charset=utf-8', url = ABPAS_URL, headers = {} } = {}) {
  const data = Buffer.from(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: { get: name => name.toLowerCase() === 'content-type' ? contentType : name.toLowerCase() === 'content-length' ? (headers['content-length'] ?? String(data.length)) : null },
    body: null,
    text: async () => data.toString('utf8')
  };
}

(async () => {
  const header = '<table><tr><th>S.No</th><th>Ulb</th><th>Zone</th><th>Ward</th><th>Colony Name</th><th>Layout Name</th></tr>';
  const goodHtml = header + '<tr><td>1</td><td>JABALPUR</td><td>2</td><td>4</td><td>TEST COLONY</td><td>TEST LAYOUT</td></tr></table>';
  const emptyHtml = header + '<tr><td colspan="6">No data available</td></tr></table>';
  const good = await fetchAbpasPublicDiagnostic({ fetchImpl: async url => { assert.strictEqual(url, ABPAS_URL); return fakeResponse({ body: goodHtml }); } });
  assert.strictEqual(good.ok, true);
  assert.strictEqual(good.fetchStatus, 'TABLE_PARSED');
  assert.strictEqual(good.totalPublishedRows, 1);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(good, 'records'), false);

  const empty = await fetchAbpasPublicDiagnostic({ fetchImpl: async () => fakeResponse({ body: emptyHtml }) });
  assert.strictEqual(empty.fetchStatus, 'VALID_EMPTY_TABLE');
  assert.strictEqual(empty.totalPublishedRows, 0);

  const unknown = await fetchAbpasPublicDiagnostic({ fetchImpl: async () => fakeResponse({ body: '<html><title>Access Denied</title><body>Request rejected</body></html>' }) });
  assert.strictEqual(unknown.fetchStatus, 'HTML_UNRECOGNIZED');
  assert.strictEqual(unknown.totalPublishedRows, null);
  assert.strictEqual(unknown.signals.accessDenied, true);

  const httpError = await fetchAbpasPublicDiagnostic({ fetchImpl: async () => fakeResponse({ status: 503, body: 'Unavailable' }) });
  assert.strictEqual(httpError.fetchStatus, 'HTTP_ERROR');
  assert.strictEqual(httpError.httpStatus, 503);

  const nonHtml = await fetchAbpasPublicDiagnostic({ fetchImpl: async () => fakeResponse({ contentType: 'application/json', body: '{}' }) });
  assert.strictEqual(nonHtml.fetchStatus, 'NON_HTML_RESPONSE');

  const redirect = await fetchAbpasPublicDiagnostic({ fetchImpl: async () => fakeResponse({ url: 'https://example.com/redirect' }) });
  assert.strictEqual(redirect.fetchStatus, 'REDIRECT_ORIGIN_REJECTED');

  const scriptHtml = '<html><head><title>ABPAS 3.0</title><script src="/assets/layout-search.js"></script></head><body>Layout Search</body></html>';
  const scriptBundle = "const route = '/api/layout/search'; fetch('/api/layouts/public');";
  const scriptCalls = [];
  const scriptDiagnostic = await fetchAbpasPublicDiagnostic({
    fetchImpl: async url => {
      scriptCalls.push(String(url));
      if (url === ABPAS_URL) return fakeResponse({ body: scriptHtml });
      assert.strictEqual(url, 'https://abpas.mpurban.gov.in/assets/layout-search.js');
      return fakeResponse({ body: scriptBundle, contentType: 'application/javascript' });
    }
  });
  assert.strictEqual(scriptDiagnostic.fetchStatus, 'HTML_UNRECOGNIZED');
  assert.deepStrictEqual(scriptDiagnostic.clientScriptDiagnostics.routeCandidates, ['/api/layout/search', '/api/layouts/public']);
  assert.deepStrictEqual(scriptDiagnostic.clientScriptDiagnostics.requestCandidates, [{ method: 'FETCH', path: '/api/layouts/public' }]);
  assert.strictEqual(scriptCalls.length, 2);

  const routeContextHtml = '<html><head><title>ABPAS 3.0</title><script src="/assets/route-context.js"></script></head></html>';
  const routeContextBundle = "const route = '/layout-update';";
  const routeContext = await fetchAbpasPublicDiagnostic({
    fetchImpl: async url => url === ABPAS_URL
      ? fakeResponse({ body: routeContextHtml })
      : fakeResponse({ body: routeContextBundle, contentType: 'application/javascript' })
  });
  assert.deepStrictEqual(routeContext.clientScriptDiagnostics.routeCandidateUsage, [{
    path: '/layout-update',
    occurrences: 1,
    classification: 'POSSIBLE_FRONTEND_ROUTE_CONTEXT',
    usageSignals: ['ROUTE_DECLARATION_NEARBY']
  }]);

  const crossOriginScript = await fetchAbpasPublicDiagnostic({
    fetchImpl: async url => url === ABPAS_URL
      ? fakeResponse({ body: '<script src="https://cdn.example.com/app.js"></script>' })
      : fakeResponse({ body: 'fetch("/api/secret")', contentType: 'application/javascript' })
  });
  assert.strictEqual(crossOriginScript.clientScriptDiagnostics.inspectedScripts[0].status, 'CROSS_ORIGIN_SKIPPED');
  assert.deepStrictEqual(crossOriginScript.clientScriptDiagnostics.requestCandidates, []);


  const prefixBytes = Buffer.alloc(2 * 1024 * 1024 + 1024, 0x61);
  let scriptCancelled = false;
  const oversizedScript = await fetchAbpasPublicDiagnostic({
    fetchImpl: async url => {
      if (url === ABPAS_URL) return fakeResponse({ body: scriptHtml });
      return {
        ...fakeResponse({ body: '', contentType: 'application/javascript', headers: { 'content-length': String(prefixBytes.length) } }),
        body: {
          getReader: () => ({
            read: async () => ({ done: false, value: prefixBytes }),
            cancel: async () => { scriptCancelled = true; },
            releaseLock: () => {}
          })
        }
      };
    }
  });
  assert.strictEqual(oversizedScript.clientScriptDiagnostics.inspectedScripts[0].status, 'INSPECTED_PREFIX');
  assert.strictEqual(oversizedScript.clientScriptDiagnostics.inspectedScripts[0].bundleBytes, 2 * 1024 * 1024);
  assert.strictEqual(oversizedScript.clientScriptDiagnostics.inspectedScripts[0].truncated, true);
  assert.strictEqual(scriptCancelled, true);

  const tooLarge = await fetchAbpasPublicDiagnostic({ fetchImpl: async () => fakeResponse({ body: 'x', headers: { 'content-length': String(2 * 1024 * 1024) } }) });
  assert.strictEqual(tooLarge.fetchStatus, 'RESPONSE_TOO_LARGE');

  console.log('ABPAS public diagnostic tests: 11/11 PASS');
})().catch(error => { console.error(error); process.exit(1); });
