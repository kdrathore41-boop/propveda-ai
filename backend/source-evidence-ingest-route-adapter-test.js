'use strict';

const assert = require('assert');
const { createSourceEvidenceIngestHandler } = require('./source-evidence-ingest-route-adapter');

function response() {
  return {
    statusCode: 200, body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

(async () => {
  const calls = [];
  const handler = createSourceEvidenceIngestHandler({
    getSource(key) { return key === 'MP_ABPAS_ARCGIS' ? { key, name: 'MP ABPAS', accessMethod: 'READ_ONLY_QUERY', allowedStatuses: ['NOT_CHECKED', 'REVIEW_REQUIRED'] } : null; },
    propertyEvidenceCommandService: { async ingestSourceEvidence(args) { calls.push(args); } },
    createId(prefix) { return prefix + '-server'; },
    createAuditRecord(action, entityId, details) { return { id: 'audit-server', action, entityId, details }; },
    isUnattestedVerifiedWrite(status) { return status === 'VERIFIED'; },
    now: () => '2026-12-31T00:00:00.000Z'
  });

  let res = response();
  await handler({ params: { id: 'p1' }, body: { sourceKey: 'mp_abpas_arcgis', dimension: 'planning', observation: 'Public record', status: 'PARTIALLY_VERIFIED', confidence: 'MEDIUM', rawEvidenceRef: '{"id":1}' } }, res);
  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.source, 'MP ABPAS');
  assert.strictEqual(res.body.sourceKey, 'MP_ABPAS_ARCGIS');
  assert.strictEqual(res.body.status, 'PARTIALLY_VERIFIED');
  assert.strictEqual(res.body.verificationMethod, 'READ_ONLY_QUERY');
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].auditRecord.action, 'EVIDENCE_INGESTED');

  res = response();
  await handler({ params: { id: 'p1' }, body: { sourceKey: 'UNKNOWN', dimension: 'PLANNING', observation: 'x' } }, res);
  assert.strictEqual(res.statusCode, 400);

  res = response();
  await handler({ params: { id: 'p1' }, body: { sourceKey: 'MP_ABPAS_ARCGIS', dimension: 'PLANNING' } }, res);
  assert.strictEqual(res.statusCode, 400);

  res = response();
  await handler({ params: { id: 'p1' }, body: { sourceKey: 'MP_ABPAS_ARCGIS', status: 'VERIFIED' } }, res);
  assert.strictEqual(res.statusCode, 403);
  assert.strictEqual(calls.length, 1);

  const missing = createSourceEvidenceIngestHandler({
    getSource: () => ({ key: 'MP_ABPAS_ARCGIS', name: 'MP ABPAS', accessMethod: 'READ_ONLY_QUERY' }),
    propertyEvidenceCommandService: { async ingestSourceEvidence() { const error = new Error('missing'); error.status = 404; throw error; } },
    createId: () => 'ev', createAuditRecord: () => ({ id: 'a', action: 'EVIDENCE_INGESTED', entityId: 'ev' }),
    isUnattestedVerifiedWrite: () => false
  });
  res = response();
  await missing({ params: { id: 'missing' }, body: { sourceKey: 'MP_ABPAS_ARCGIS', dimension: 'PLANNING', observation: 'x' } }, res);
  assert.strictEqual(res.statusCode, 404);

  assert.throws(() => createSourceEvidenceIngestHandler({}), /dependencies are required/);
  console.log('Source evidence ingest route adapter tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
