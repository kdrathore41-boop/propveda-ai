'use strict';

const assert = require('assert');
const { createPropertyMutationHandlers, normalizePropertyPatch } = require('./property-mutation-route-adapter');

function response() {
  return {
    statusCode: 200, body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
const calls = [];
const property = { id: 'p1', propertyId: 'PV-1', name: 'Plot A', location: 'Barela', updatedAt: '2026-12-31T00:00:00.000Z' };
const handlers = createPropertyMutationHandlers({
  propertyRecordService: {
    async createProperty(args) { calls.push(['create', args]); },
    async updateProperty(args) {
      calls.push(['update', args]);
      return { records: { properties: [{ ...property, ...args.changes }] } };
    }
  },
  propertyCommandService: {
    async changeInventoryStatus(args) {
      calls.push(['status', args]);
      return { records: { properties: [{ ...property, inventoryStatus: args.status }] } };
    }
  },
  propertyEvidenceCommandService: {
    async appendEvidence(args) { calls.push(['evidence', args]); }
  },
  buildProperty(body) { return { id: 'p1', propertyId: 'PV-1', ...body }; },
  createAuditRecord(action, entityId, details) {
    return { id: 'audit-' + calls.length, action, entityId, details, actor: 'server' };
  },
  publicPropertyView(row) { return { id: row.id, propertyId: row.propertyId, name: row.name }; }
});

(async () => {
  assert.deepStrictEqual(normalizePropertyPatch({
    type: 'PLOT', propertyType: 'HOUSE', askingPrice: 100, price: 90, area: 1000
  }), { propertyType: 'HOUSE', price: 90, size: 1000 });

  let res = response();
  await handlers.create({ body: { name: 'Plot A', location: 'Barela' } }, res);
  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.id, 'p1');
  assert.strictEqual(calls[0][1].auditRecord.action, 'PROPERTY_CREATED');
  assert.strictEqual(calls[0][1].auditRecord.entityId, 'p1');

  res = response();
  await handlers.update({ params: { id: 'PV-1' }, body: { askingPrice: 100, area: 1000 } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(res.body.property, { id: 'p1', propertyId: 'PV-1', name: 'Plot A' });
  assert.deepStrictEqual(calls[1][1].changes, { price: 100, size: 1000 });
  assert.deepStrictEqual(calls[1][1].auditRecord.details.changedFields, ['askingPrice', 'area']);

  res = response();
  await handlers.changeInventoryStatus({ params: { id: 'PV-1' }, body: { status: 'inactive' } }, res);
  assert.deepStrictEqual(res.body, { propertyId: 'PV-1', inventoryStatus: 'INACTIVE' });
  assert.strictEqual(calls[2][1].auditRecord.action, 'PROPERTY_INVENTORY_STATUS_CHANGED');

  const evidence = { id: 'e1', propertyId: 'PV-1', status: 'REVIEW_REQUIRED' };
  res = response();
  await handlers.appendEvidence({ params: { id: 'PV-1' }, body: { evidenceRecord: evidence } }, res);
  assert.strictEqual(res.statusCode, 201);
  assert.deepStrictEqual(res.body, evidence);
  assert.strictEqual(calls[3][1].auditRecord.entityId, 'e1');

  const failing = createPropertyMutationHandlers({
    propertyRecordService: {
      async createProperty() { const error = new Error('duplicate'); error.status = 409; error.existingPropertyId = 'PV-2'; throw error; },
      async updateProperty() { throw new Error('internal secret'); }
    },
    propertyCommandService: { async changeInventoryStatus() {} },
    propertyEvidenceCommandService: { async appendEvidence() {} },
    buildProperty: () => property,
    createAuditRecord: (action, entityId, details) => ({ id: 'x', action, entityId, details }),
    publicPropertyView: row => row
  });
  res = response();
  await failing.create({ body: {} }, res);
  assert.strictEqual(res.statusCode, 409);
  assert.deepStrictEqual(res.body, { error: 'duplicate', existingPropertyId: 'PV-2' });

  res = response();
  await failing.update({ params: { id: 'p1' }, body: { name: 'x' } }, res);
  assert.strictEqual(res.statusCode, 500);
  assert.deepStrictEqual(res.body, {
    error: 'Property command could not be completed', code: 'PROPERTY_COMMAND_FAILED'
  });

  assert.throws(() => createPropertyMutationHandlers({}), /required/);
  console.log('Property mutation route adapter tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
