'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createPropertyRecordCommandService } = require('./property-record-command-service');

function makeStore() {
  const data = {
    properties: {
      records: [
        { id: 'p1', propertyId: 'PV-1', name: 'Plot A', location: 'Barela', khasra: '12' },
        { id: 'p2', propertyId: 'PV-2', name: 'Plot B', location: 'Katangi', khasra: '8' }
      ],
      version: 3
    },
    audit: { records: [], version: 4 }
  };
  const commits = [];
  return {
    data, commits,
    async readCollections(names) {
      return Object.fromEntries(names.map(name => [name, {
        records: data[name].records.map(row => ({ ...row })), version: data[name].version
      }]));
    },
    async commitCollections(updates, expected) {
      for (const update of updates) {
        if (data[update.collection].version !== expected[update.collection]) {
          const error = new Error('version conflict'); error.status = 409; throw error;
        }
      }
      commits.push({ updates, expected });
      const versions = {};
      for (const update of updates) {
        data[update.collection] = { records: update.records, version: expected[update.collection] + 1 };
        versions[update.collection] = expected[update.collection] + 1;
      }
      return versions;
    }
  };
}

(async () => {
  const store = makeStore();
  const service = createPropertyRecordCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });

  const created = { id: 'p3', propertyId: 'PV-3', name: 'New Plot', location: 'Shahpura', khasra: '21' };
  const createResult = await service.createProperty({
    property: created,
    auditRecord: { id: 'a1', action: 'PROPERTY_CREATED', entityId: 'wrong' }
  });
  assert.deepStrictEqual(createResult.versions, { audit: 5, properties: 4 });
  assert.strictEqual(store.data.properties.records.at(-1).id, 'p3');
  assert.strictEqual(store.data.audit.records.at(-1).entityId, 'p3');

  const updateResult = await service.updateProperty({
    propertyId: 'PV-3',
    changes: { name: 'New Plot Phase 2', price: 125000 },
    auditRecord: { id: 'a2', action: 'PROPERTY_UPDATED', details: { actor: 'admin' } }
  });
  assert.deepStrictEqual(updateResult.versions, { audit: 6, properties: 5 });
  const updated = store.data.properties.records.find(row => row.id === 'p3');
  assert.strictEqual(updated.name, 'New Plot Phase 2');
  assert.strictEqual(updated.price, 125000);
  assert.ok(updated.updatedAt);
  assert.deepStrictEqual(store.data.audit.records.at(-1).details, {
    actor: 'admin', changedFields: ['name', 'price']
  });

  const before = store.commits.length;
  await assert.rejects(() => service.createProperty({
    property: { id: 'p4', name: ' plot a ', location: 'BARELA', khasra: '12' },
    auditRecord: { id: 'a3', action: 'PROPERTY_CREATED' }
  }), error => error.status === 409 && error.existingPropertyId === 'PV-1');
  await assert.rejects(() => service.updateProperty({
    propertyId: 'p3',
    changes: { name: 'Plot A', location: 'Barela', khasra: '12' },
    auditRecord: { id: 'a4', action: 'PROPERTY_UPDATED' }
  }), error => error.status === 409);
  await assert.rejects(() => service.updateProperty({
    propertyId: 'missing', changes: { name: 'X' },
    auditRecord: { id: 'a5', action: 'PROPERTY_UPDATED' }
  }), error => error.status === 404);
  await assert.rejects(() => service.updateProperty({
    propertyId: 'p3', changes: { inventoryStatus: 'INACTIVE' },
    auditRecord: { id: 'a6', action: 'PROPERTY_UPDATED' }
  }), /Unsupported property fields/);
  assert.strictEqual(store.commits.length, before, 'rejected operations must not commit');

  const full = makeStore();
  full.data.audit.records = Array.from({ length: 500 }, (_, i) => ({ id: 'old-' + i }));
  const fullService = createPropertyRecordCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: full })
  });
  await fullService.updateProperty({
    propertyId: 'p1', changes: { district: 'Jabalpur' },
    auditRecord: { id: 'a7', action: 'PROPERTY_UPDATED' }
  });
  assert.strictEqual(full.data.audit.records.length, 500);
  assert.strictEqual(full.data.audit.records.at(-1).id, 'a7');

  assert.throws(() => createPropertyRecordCommandService({ transactionRunner: {} }), /required/);
  console.log('Property record command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
