'use strict';

const { parseAbpasLayoutHtml } = require('./source-connectors');

const ABPAS_URL = 'https://abpas.mpurban.gov.in/LayoutSketch';
const MAX_HTML_BYTES = 1024 * 1024;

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

module.exports = { ABPAS_URL, MAX_HTML_BYTES, readBoundedBody, fetchAbpasPublicDiagnostic };
