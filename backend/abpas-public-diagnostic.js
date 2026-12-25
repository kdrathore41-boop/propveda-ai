'use strict';

const {
  parseAbpasLayoutHtml,
  extractAbpasClientRouteCandidates,
  extractAbpasRequestCandidates,
  extractAbpasDynamicRequestCallShapes
} = require('./source-connectors');

const ABPAS_URL = 'https://abpas.mpurban.gov.in/LayoutSketch';
const MAX_HTML_BYTES = 1024 * 1024;
const MAX_SCRIPT_BYTES = 2 * 1024 * 1024;
const MAX_SCRIPT_FETCHES = 3;

async function readBoundedBody(response, maxBytes = MAX_HTML_BYTES) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('ABPAS_RESPONSE_TOO_LARGE');
  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('ABPAS_RESPONSE_TOO_LARGE');
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('ABPAS_RESPONSE_TOO_LARGE');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock?.();
  }
  return Buffer.concat(chunks, total).toString('utf8');
}


// Read at most maxBytes from a public script. Oversized bundles are inspected
// as a prefix; the remainder is cancelled rather than downloaded.
async function readBoundedPrefix(response, maxBytes = MAX_SCRIPT_BYTES) {
  if (!response.body?.getReader) {
    const text = await response.text();
    const bytes = Buffer.from(text, 'utf8');
    return { text: bytes.subarray(0, maxBytes).toString('utf8'), bytesRead: Math.min(bytes.length, maxBytes), truncated: bytes.length > maxBytes };
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - total;
      const part = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      if (part.byteLength) {
        chunks.push(Buffer.from(part));
        total += part.byteLength;
      }
      if (value.byteLength > remaining) {
        truncated = true;
        await reader.cancel();
        break;
      }
    }
    if (!truncated && total === maxBytes) {
      truncated = true;
      await reader.cancel();
    }
  } finally {
    reader.releaseLock?.();
  }
  return { text: Buffer.concat(chunks, total).toString('utf8'), bytesRead: total, truncated };
}


function classifyAbpasRouteCandidateUsage(bundle = '') {
  const source = String(bundle || '');
  return extractAbpasClientRouteCandidates(source).map(path => {
    const signals = new Set();
    let offset = 0;
    let occurrences = 0;
    while ((offset = source.indexOf(path, offset)) !== -1) {
      occurrences += 1;
      const context = source.slice(Math.max(0, offset - 180), Math.min(source.length, offset + path.length + 180));
      if (/\\b(fetch|axios|XMLHttpRequest)\\b|\\.open\\s*\\(/i.test(context)) signals.add('REQUEST_CALLSITE_NEARBY');
      if (/\\b(route|routes|path|createBrowserRouter|useRoutes|Route)\\b/i.test(context)) signals.add('ROUTE_DECLARATION_NEARBY');
      if (/\\b(navigate|href|to)\\b/i.test(context)) signals.add('NAVIGATION_REFERENCE_NEARBY');
      offset += path.length;
    }
    const usageSignals = [...signals];
    const classification = usageSignals.includes('REQUEST_CALLSITE_NEARBY')
      ? 'POSSIBLE_REQUEST_CONTEXT'
      : usageSignals.includes('ROUTE_DECLARATION_NEARBY')
        ? 'POSSIBLE_FRONTEND_ROUTE_CONTEXT'
        : usageSignals.includes('NAVIGATION_REFERENCE_NEARBY')
          ? 'POSSIBLE_NAVIGATION_CONTEXT'
          : 'UNKNOWN_CONTEXT';
    return { path, occurrences, classification, usageSignals };
  });
}

async function inspectAbpasClientScripts(html, pageUrl, fetchImpl) {
  const origin = new URL(ABPAS_URL).origin;
  const sources = [...String(html || '').matchAll(/<script\b([^>]*)>/gi)]
    .map(([, attrs]) => {
      const match = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      return match ? match[1].replace(/&amp;/gi, '&').split(/[?#]/)[0] : null;
    })
    .filter(Boolean)
    .slice(0, MAX_SCRIPT_FETCHES);
  const inspected = [];
  const routeCandidates = new Set();
  const requestCandidates = new Map();
  const inspectedBundles = [];
  const dynamicRequestCallShapes = new Map();

  for (const source of sources) {
    let assetUrl;
    try {
      assetUrl = new URL(source, pageUrl);
      if (assetUrl.origin !== origin) {
        inspected.push({ path: null, status: 'CROSS_ORIGIN_SKIPPED' });
        continue;
      }
      const response = await fetchImpl(assetUrl.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          accept: 'application/javascript,text/javascript,*/*',
          'user-agent': 'Mozilla/5.0 (compatible; NarmadaXAI-public-diagnostic/1.0)',
          referer: pageUrl
        },
        signal: AbortSignal.timeout(5000)
      });
      const finalUrl = response.url || assetUrl.toString();
      if (new URL(finalUrl).origin !== origin) {
        inspected.push({ path: assetUrl.pathname, status: 'REDIRECT_ORIGIN_REJECTED', httpStatus: response.status });
        continue;
      }
      const contentType = response.headers?.get?.('content-type') || null;
      if (!response.ok) {
        inspected.push({ path: assetUrl.pathname, status: 'HTTP_ERROR', httpStatus: response.status });
        continue;
      }
      if (contentType && !/(javascript|ecmascript|text\/plain)/i.test(contentType)) {
        inspected.push({ path: assetUrl.pathname, status: 'NON_SCRIPT_RESPONSE', contentType });
        continue;
      }
      const bounded = await readBoundedPrefix(response, MAX_SCRIPT_BYTES);
      const bundle = bounded.text;
      inspectedBundles.push(bundle);
      extractAbpasClientRouteCandidates(bundle).forEach(path => routeCandidates.add(path));
      extractAbpasRequestCandidates(bundle).forEach(item => requestCandidates.set(item.method + ' ' + item.path, item));
      extractAbpasDynamicRequestCallShapes(bundle).forEach(item => {
        const key = item.method + ' ' + item.argumentKind;
        dynamicRequestCallShapes.set(key, { ...item, count: (dynamicRequestCallShapes.get(key)?.count || 0) + item.count });
      });
      inspected.push({ path: assetUrl.pathname, status: bounded.truncated ? 'INSPECTED_PREFIX' : 'INSPECTED', httpStatus: response.status, contentType, bundleBytes: bounded.bytesRead, truncated: bounded.truncated });
    } catch (error) {
      const reason = String(error?.message || 'UNKNOWN_ERROR');
      inspected.push({ path: assetUrl?.pathname || null, status: reason === 'ABPAS_RESPONSE_TOO_LARGE' ? 'SCRIPT_TOO_LARGE' : reason === 'TimeoutError' || reason === 'ABORT_ERR' ? 'TIMEOUT' : 'FETCH_FAILED' });
    }
  }

  return {
    inspectedScripts: inspected,
    routeCandidates: [...routeCandidates].slice(0, 40),
    routeCandidateUsage: classifyAbpasRouteCandidateUsage(inspectedBundles.join('\\n')).slice(0, 40),
    requestCandidates: [...requestCandidates.values()].slice(0, 25),
    dynamicRequestCallShapes: [...dynamicRequestCallShapes.values()].slice(0, 12),
    note: 'Only bounded, same-origin public script assets were inspected. Candidate routes are clues, not confirmed APIs; no requests were sent to discovered routes.'
  };
}

async function fetchAbpasPublicDiagnostic({ fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  const checkedAt = now().toISOString();
  const base = { sourceKey: 'MP_ABPAS', sourceUrl: ABPAS_URL, checkedAt, mode: 'READ_ONLY_PUBLIC_PORTAL_DIAGNOSTIC' };
  try {
    if (typeof fetchImpl !== 'function') throw new Error('FETCH_UNAVAILABLE');
    const response = await fetchImpl(ABPAS_URL, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'Mozilla/5.0 (compatible; NarmadaXAI-public-diagnostic/1.0)',
        'accept-language': 'en-IN,en;q=0.9',
        referer: 'https://abpas.mpurban.gov.in/'
      },
      signal: AbortSignal.timeout(10000)
    });
    const finalUrl = response.url || ABPAS_URL;
    if (new URL(finalUrl).origin !== new URL(ABPAS_URL).origin) {
      return { ...base, ok: false, fetchStatus: 'REDIRECT_ORIGIN_REJECTED', httpStatus: response.status, failureReason: 'Government portal redirected outside its official origin; response was not parsed.' };
    }
    const contentType = response.headers?.get?.('content-type') || null;
    if (!response.ok) {
      return { ...base, ok: false, fetchStatus: 'HTTP_ERROR', httpStatus: response.status, contentType, failureReason: 'Government portal returned a non-success HTTP status.' };
    }
    if (contentType && !/html|xhtml/i.test(contentType)) {
      return { ...base, ok: false, fetchStatus: 'NON_HTML_RESPONSE', httpStatus: response.status, contentType, failureReason: 'Portal response was not identified as HTML; no records were parsed.' };
    }
    const html = await readBoundedBody(response);
    const parsed = parseAbpasLayoutHtml(html);
    const d = parsed.diagnostics || {};
    const clientScriptDiagnostics = !parsed.ok && (d.scriptSources || []).length
      ? await inspectAbpasClientScripts(html, finalUrl, fetchImpl)
      : null;
    const fetchStatus = parsed.ok
      ? (parsed.parseStatus === 'VALID_EMPTY_TABLE' ? 'VALID_EMPTY_TABLE' : 'TABLE_PARSED')
      : 'HTML_UNRECOGNIZED';
    return {
      ...base,
      ok: parsed.ok,
      fetchStatus,
      httpStatus: response.status,
      contentType,
      finalUrl,
      htmlBytes: Buffer.byteLength(html, 'utf8'),
      parseStatus: parsed.parseStatus || 'UNRECOGNIZED_HTML',
      headerRecognized: Boolean(d.headerRecognized),
      tableRowCount: Number.isFinite(d.trRows) ? d.trRows : null,
      totalPublishedRows: parsed.ok ? parsed.totalPublishedRows : null,
      matchedRows: parsed.ok ? parsed.matched : null,
      pageTitle: d.pageTitle || null,
      ...(clientScriptDiagnostics ? { clientScriptDiagnostics } : {}),
      signals: {
        accessDenied: Boolean(d.hasAccessDeniedSignal),
        captcha: Boolean(d.hasCaptchaSignal),
        javascriptShell: Boolean(d.hasJavaScriptShellSignal),
        scriptCount: Number.isFinite(d.scriptCount) ? d.scriptCount : 0
      },
      failureReason: parsed.ok ? null : 'HTTP request succeeded, but the expected ABPAS Layout Search table was not recognized. This is not evidence that no layouts exist.',
      note: 'Read-only diagnostic only. No property matching, evidence ingestion, or title/ownership verification was performed.'
    };
  } catch (error) {
    const reason = String(error?.message || 'UNKNOWN_ERROR').slice(0, 120);
    const tooLarge = reason === 'ABPAS_RESPONSE_TOO_LARGE';
    return {
      ...base,
      ok: false,
      fetchStatus: tooLarge ? 'RESPONSE_TOO_LARGE' : reason === 'TimeoutError' || reason === 'ABORT_ERR' ? 'TIMEOUT' : 'FETCH_FAILED',
      httpStatus: null,
      failureReason: tooLarge ? 'Portal response exceeded the 1 MiB diagnostic limit.' : reason === 'TimeoutError' || reason === 'ABORT_ERR' ? 'Government portal did not respond within the 10-second limit.' : 'Government portal could not be fetched or parsed.',
      errorCode: reason
    };
  }
}

module.exports = { ABPAS_URL, MAX_HTML_BYTES, MAX_SCRIPT_BYTES, MAX_SCRIPT_FETCHES, readBoundedBody, readBoundedPrefix, inspectAbpasClientScripts, fetchAbpasPublicDiagnostic };
