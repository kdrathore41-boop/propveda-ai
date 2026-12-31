'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createBuyerPropertyInterestCommandService } = require('./buyer-property-interest-command-service');

function makeStore() {
  const data = {
    users: { records: [{ id: 'u1' }], version: 1 },
    properties: { records: [{ id: 'p1' }], version: 1 },
    user_property_interest: { records: [], version: 1 },
    crm_events: { records: [], version: 1 }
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
      commits.push(updates);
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
  const service = createBuyerPropertyInterestCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.recordInterest({
    interest: { id: 'i1', userId: 'u1', propertyId: 'p1', interest: 'SAVED', notes: 'shortlist' },
    crmEvent: { id: 'e1', type: 'PROPERTY_INTEREST', entityId: 'u1',
      payload: { propertyId: 'p1', interest: 'SAVED' } }
  });
  assert.deepStrictEqual(store.commits[0].map(x => x.collection), ['crm_events', 'user_property_interest']);
  assert.strictEqual(store.data.user_property_interest.records[0].id, 'i1');
  assert.strictEqual(store.data.crm_events.records[0].payload.propertyId, 'p1');

  const before = store.commits.length;
  await assert.rejects(() => service.recordInterest({
    interest: { id: 'i2', userId: 'missing', propertyId: 'p1', interest: 'SAVED' },
    crmEvent: { id: 'e2', type: 'PROPERTY_INTEREST', entityId: 'missing',
      payload: { propertyId: 'p1', interest: 'SAVED' } }
  }), error => error.status === 404);
  await assert.rejects(() => service.recordInterest({
    interest: { id: 'i3', userId: 'u1', propertyId: 'missing', interest: 'SAVED' },
    crmEvent: { id: 'e3', type: 'PROPERTY_INTEREST', entityId: 'u1',
      payload: { propertyId: 'missing', interest: 'SAVED' } }
  }), error => error.status === 404);
  await assert.rejects(() => service.recordInterest({
    interest: { id: 'i4', userId: 'u1', propertyId: 'p1', interest: 'ADMIN' },
    crmEvent: { id: 'e4', type: 'PROPERTY_INTEREST', entityId: 'u1',
      payload: { propertyId: 'p1', interest: 'ADMIN' } }
  }), /valid buyer-property interest/);
  assert.strictEqual(store.commits.length, before);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createBuyerPropertyInterestCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(() => failingService.recordInterest({
    interest: { id: 'i9', userId: 'u1', propertyId: 'p1', interest: 'VIEWED' },
    crmEvent: { id: 'e9', type: 'PROPERTY_INTEREST', entityId: 'u1',
      payload: { propertyId: 'p1', interest: 'VIEWED' } }
  }), /simulated commit failure/);
  assert.strictEqual(failingStore.data.user_property_interest.records.length, 0);
  assert.strictEqual(failingStore.data.crm_events.records.length, 0);

  console.log('Buyer property interest command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
