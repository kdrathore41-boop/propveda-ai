'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createBuyerActivityCommandService } = require('./buyer-activity-command-service');

function makeStore() {
  const data = {
    buyers: { records: [{ buyerId: 'b1' }], version: 1 },
    buyer_activity: { records: [{ activityId: 'old', buyerId: 'b1', type: 'VIEW' }], version: 4 },
    audit: { records: [], version: 2 }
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
  const service = createBuyerActivityCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.recordActivity({
    buyerId: 'b1',
    activity: { activityId: 'act1', buyerId: 'b1', type: 'SAVE', propertyId: 'p1' },
    auditRecord: { id: 'audit1', action: 'BUYER_ACTIVITY_RECORDED', entityId: 'b1' }
  });
  assert.deepStrictEqual(store.commits[0].map(row => row.collection), ['audit', 'buyer_activity']);
  assert.strictEqual(store.data.buyer_activity.records.at(-1).activityId, 'act1');
  assert.strictEqual(store.data.audit.records.at(-1).entityId, 'b1');

  const count = store.commits.length;
  await assert.rejects(
    () => service.recordActivity({
      buyerId: 'missing',
      activity: { activityId: 'act2', buyerId: 'missing', type: 'VIEW' },
      auditRecord: { id: 'audit2', action: 'BUYER_ACTIVITY_RECORDED', entityId: 'missing' }
    }),
    error => error.status === 404
  );
  assert.strictEqual(store.commits.length, count);

  await assert.rejects(
    () => service.recordActivity({
      buyerId: 'b1',
      activity: { activityId: 'act3', buyerId: 'other', type: 'VIEW' },
      auditRecord: { id: 'audit3', action: 'BUYER_ACTIVITY_RECORDED', entityId: 'b1' }
    }),
    /matching the buyer/
  );
  await assert.rejects(
    () => service.recordActivity({
      buyerId: 'b1',
      activity: { activityId: 'act4', buyerId: 'b1', type: 'ADMIN' },
      auditRecord: { id: 'audit4', action: 'BUYER_ACTIVITY_RECORDED', entityId: 'b1' }
    }),
    /matching the buyer/
  );

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createBuyerActivityCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(
    () => failingService.recordActivity({
      buyerId: 'b1',
      activity: { activityId: 'act5', buyerId: 'b1', type: 'ENQUIRY' },
      auditRecord: { id: 'audit5', action: 'BUYER_ACTIVITY_RECORDED', entityId: 'b1' }
    }),
    /simulated commit failure/
  );
  assert.strictEqual(failingStore.data.buyer_activity.records.length, 1);
  assert.strictEqual(failingStore.data.audit.records.length, 0);
  console.log('Buyer activity command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
