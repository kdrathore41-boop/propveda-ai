'use strict';

const assert = require('assert');
const { createAbpasImportHandler } = require('./abpas-import-route-adapter');

function response() {
  return {
    statusCode: 200, body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

(async () => {
  const calls = [];
  const record = {
    objectid: 42, colony: 'Barela Main', plotno: 'P-7', wardno: '3',
    plotarea: 100, plotarea_sqft: 1076, landusename: 'Residential'
  };
  const handler = createAbpasImportHandler({
    async searchRecords(args) { calls.push(['search', args]); return { ok: true, records: [record], checkedAt: '2026-12-31T00:00:00.000Z' }; },
    propertyEvidenceCommandService: {
      async importAbpasProfile(args) { calls.push(['import', args]); }
    },
    createId(prefix) { return prefix + '-server-id'; },
    createAuditRecord(action, entityId, details) { return { id: 'audit-server', action, entityId, details }; },
    publicPropertyView(property) { return { id: property.id, name: property.name }; },
    now: () => '2026-12-31T00:00:00.000Z'
  });

  let res = response();
  await handler({ body: { area: 'Barela', objectId: '42', colony: 'Barela Main', plotno: 'P-7' } }, res);
  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.status, 'NOT_CHECKED');
  assert.strictEqual(calls[0][0], 'search');
  assert.strictEqual(calls[1][0], 'import');
  assert.strictEqual(calls[1][1].property.sourceRecordId, '42');
  assert.strictEqual(calls[1][1].property.inventoryStatus, 'INACTIVE');
  assert.strictEqual(calls[1][1].evidenceRecord.status, 'NOT_CHECKED');
  assert.strictEqual(calls[1][1].auditRecord.action, 'ABPAS_PUBLIC_RECORD_IMPORTED');

  const invalid = response();
  await handler({ body: { area: 'JABALPUR', objectId: '42', colony: 'x', plotno: 'P-7' } }, invalid);
  assert.strictEqual(invalid.statusCode, 400);

  const noMatch = createAbpasImportHandler({
    async searchRecords() { return { ok: true, records: [{ ...record, objectid: 99 }] }; },
    propertyEvidenceCommandService: { async importAbpasProfile() { throw new Error('must not import'); } },
    createId: () => 'x', createAuditRecord: () => ({}), publicPropertyView: x => x
  });
  const conflict = response();
  await noMatch({ body: { area: 'Barela', objectId: '42', colony: 'Barela Main', plotno: 'P-7' } }, conflict);
  assert.strictEqual(conflict.statusCode, 409);
  assert.strictEqual(conflict.body.matchedRecords, 0);

  const lookupFailure = createAbpasImportHandler({
    async searchRecords() { return { ok: false }; },
    propertyEvidenceCommandService: { async importAbpasProfile() {} },
    createId: () => 'x', createAuditRecord: () => ({}), publicPropertyView: x => x
  });
  const failed = response();
  await lookupFailure({ body: { area: 'Barela', objectId: '42', colony: 'Barela Main', plotno: 'P-7' } }, failed);
  assert.strictEqual(failed.statusCode, 502);

  const duplicate = createAbpasImportHandler({
    async searchRecords() { return { ok: true, records: [record] }; },
    propertyEvidenceCommandService: {
      async importAbpasProfile() { const error = new Error('duplicate'); error.status = 409; error.existingPropertyId = 'prop-old'; throw error; }
    },
    createId: () => 'x', createAuditRecord: () => ({}), publicPropertyView: x => x
  });
  const duplicateRes = response();
  await duplicate({ body: { area: 'Barela', objectId: '42', colony: 'Barela Main', plotno: 'P-7' } }, duplicateRes);
  assert.strictEqual(duplicateRes.statusCode, 409);
  assert.strictEqual(duplicateRes.body.propertyId, 'prop-old');

  const failure = createAbpasImportHandler({
    async searchRecords() { return { ok: true, records: [record] }; },
    propertyEvidenceCommandService: { async importAbpasProfile() { throw new Error('sensitive internals'); } },
    createId: () => 'x', createAuditRecord: () => ({}), publicPropertyView: x => x
  });
  const failureRes = response();
  await failure({ body: { area: 'Barela', objectId: '42', colony: 'Barela Main', plotno: 'P-7' } }, failureRes);
  assert.strictEqual(failureRes.statusCode, 500);
  assert.deepStrictEqual(failureRes.body, { error: 'ABPAS import could not be completed' });

  assert.throws(() => createAbpasImportHandler({}), /dependencies are required/);
  console.log('ABPAS import route adapter tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
