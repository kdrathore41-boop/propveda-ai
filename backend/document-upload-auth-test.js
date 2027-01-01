const assert = require('assert');
const http = require('http');
const express = require('express');
const { createDocumentAnalysisRouter } = require('./document-intelligence');

async function postDocument(port, authorization) {
  const form = new FormData();
  form.append('document', new Blob([Buffer.from('%PDF-1.7\\nsample document')], { type: 'application/pdf' }), 'sample.pdf');
  const headers = authorization ? { Authorization: authorization } : {};
  return fetch(`http://127.0.0.1:${port}/api/analyze-document`, { method: 'POST', headers, body: form });
}

(async () => {
  process.env.LEAD_ADMIN_TOKEN = 'configured-test-secret';
  process.env.GEMINI_API_KEY = 'test-provider-key';
  let providerCalls = 0;
  const app = express();
  app.use('/api', createDocumentAnalysisRouter({
    isAuthorized: req => req.get('authorization') === 'Bearer configured-test-secret',
    fetch: async () => {
      providerCalls += 1;
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Extracted sample text' }] } }] }) };
    }
  }));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const denied = await postDocument(port, null);
    assert.strictEqual(denied.status, 401, 'unauthorized upload must return 401');
    assert.strictEqual(providerCalls, 0, 'unauthorized upload must not call the AI provider');

    const accepted = await postDocument(port, 'Bearer configured-test-secret');
    assert.strictEqual(accepted.status, 200, 'authorized upload should be accepted');
    const payload = await accepted.json();
    assert.strictEqual(payload.status, 'REVIEW_REQUIRED');
    assert.strictEqual(payload.verification, 'NOT_VERIFIED');
    assert.strictEqual(payload.retention, 'NOT_STORED_BY_THIS_ENDPOINT');
    assert.strictEqual(payload.extractedText, 'Extracted sample text');
    assert.strictEqual(providerCalls, 1, 'authorized upload should call the AI provider once');
    console.log('Document upload authorization integration tests: 2/2 PASS');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
