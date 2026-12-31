'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createPropertyCommandService } = require('./property-command-service');

function makeStore() {
  const data = {
    properties: {
      records: [
        { id: 'p1', propertyId: 'PV-1', inventoryStatus: 'ACTIVE' },
        { id: 'p2', propertyId: 'PV-2', inventoryStatus: 'INACTIVE' }
      ],
      version: 11
    },
    audit: { records: [], version: 6 }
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
  const service = createPropertyCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  const result = await service.changeInventoryStatus({
    propertyId: 'PV-1',
    status: 'inactive',
    auditRecord: {
      id: 'aud-1',
      action: 'PROPERTY_INVENTORY_STATUS_CHANGED',
      entityId: 'placeholder',
      details: { source: 'admin' }
    }
  });
  assert.deepStrictEqual(result.versions, { audit: 7, properties: 12 });
  const updated = store.data.properties.records.find(row => row.id === 'p1');
  assert.strictEqual(updated.inventoryStatus, 'INACTIVE');
  assert.ok(updated.updatedAt);
  const audit = store.data.audit.records[0];
  assert.strictEqual(audit.entityId, 'p1');
  assert.strictEqual(audit.details.status, 'INACTIVE');
  assert.strictEqual(audit.details.source, 'admin');
  assert.deepStrictEqual(store.commits[0].updates.map(row => row.collection), ['audit', 'properties']);
  assert.deepStrictEqual(store.commits[0].expected, { properties: 11, audit: 6 });

  const count = store.commits.length;
  await assert.rejects(() => service.changeInventoryStatus({
    propertyId: 'missing', status: 'ACTIVE',
    auditRecord: { id: 'aud-2', action: 'PROPERTY_INVENTORY_STATUS_CHANGED' }
  }), error => error.status === 404);
  assert.strictEqual(store.commits.length, count);

  await assert.rejects(() => service.changeInventoryStatus({
    propertyId: 'p1', status: 'PENDING',
    auditRecord: { id: 'aud-3', action: 'PROPERTY_INVENTORY_STATUS_CHANGED' }
  }), /must be ACTIVE or INACTIVE/);

  await assert.rejects(() => service.changeInventoryStatus({
    propertyId: 'p1', status: 'ACTIVE',
    auditRecord: { id: 'aud-4', action: 'WRONG_ACTION' }
  }), /audit record is required/);

  const full = makeStore();
  full.data.audit.records = Array.from({ length: 500 }, (_, i) => ({ id: 'old-' + i }));
  const fullService = createPropertyCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: full })
  });
  await fullService.changeInventoryStatus({
    propertyId: 'p2', status: 'ACTIVE',
    auditRecord: { id: 'aud-5', action: 'PROPERTY_INVENTORY_STATUS_CHANGED' }
  });
  assert.strictEqual(full.data.audit.records.length, 500);
  assert.strictEqual(full.data.audit.records.at(-1).id, 'aud-5');

  assert.throws(() => createPropertyCommandService({ transactionRunner: {} }), /required/);
  console.log('Property command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
