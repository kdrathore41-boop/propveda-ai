'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createBuyerProfileCommandService } = require('./buyer-profile-command-service');

function makeStore() {
  const data = {
    buyers: { records: [{ buyerId: 'b0', name: 'Existing', createdAt: 'old' }], version: 2 },
    audit: { records: [], version: 5 }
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
  const service = createBuyerProfileCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });

  await service.createBuyerProfile({
    buyer: { buyerId: 'b1', name: 'A Buyer', purpose: 'INVESTMENT', createdAt: 'forged', updatedAt: 'forged' },
    auditRecord: { id: 'a1', action: 'BUYER_PROFILE_CREATED', entityId: 'b1', createdAt: '2026-12-31T00:00:00.000Z' }
  });
  assert.deepStrictEqual(store.commits[0].map(x => x.collection), ['audit', 'buyers']);
  assert.strictEqual(store.data.buyers.records.at(-1).buyerId, 'b1');
  assert.strictEqual(store.data.buyers.records.at(-1).createdAt, '2026-12-31T00:00:00.000Z');
  assert.strictEqual(store.data.buyers.records.at(-1).updatedAt, '2026-12-31T00:00:00.000Z');
  assert.strictEqual(store.data.audit.records.at(-1).entityId, 'b1');
  assert.strictEqual(store.data.buyers.records.length, 2);

  const commitsBeforeDuplicate = store.commits.length;
  await assert.rejects(
    () => service.createBuyerProfile({
      buyer: { buyerId: 'b1', name: 'Duplicate' },
      auditRecord: { id: 'a2', action: 'BUYER_PROFILE_CREATED', entityId: 'b1' }
    }),
    error => error.status === 409 && error.existingBuyerId === 'b1'
  );
  assert.strictEqual(store.commits.length, commitsBeforeDuplicate);

  await service.updateBuyerProfile({
    buyerId: 'b1',
    changes: { buyerId: 'b1', name: 'Updated Buyer', createdAt: 'forged', updatedAt: 'forged' },
    auditRecord: { id: 'a3', action: 'BUYER_PROFILE_UPDATED', entityId: 'b1', createdAt: '2026-12-31T01:00:00.000Z' }
  });
  const updated = store.data.buyers.records.find(x => x.buyerId === 'b1');
  assert.strictEqual(updated.name, 'Updated Buyer');
  assert.strictEqual(updated.createdAt, '2026-12-31T00:00:00.000Z');
  assert.strictEqual(updated.updatedAt, '2026-12-31T01:00:00.000Z');
  assert.strictEqual(store.data.audit.records.at(-1).action, 'BUYER_PROFILE_UPDATED');

  const commitsBeforeMissing = store.commits.length;
  await assert.rejects(
    () => service.updateBuyerProfile({
      buyerId: 'missing',
      changes: { buyerId: 'missing', name: 'No buyer' },
      auditRecord: { id: 'a4', action: 'BUYER_PROFILE_UPDATED', entityId: 'missing' }
    }),
    error => error.status === 404
  );
  assert.strictEqual(store.commits.length, commitsBeforeMissing);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createBuyerProfileCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(
    () => failingService.createBuyerProfile({
      buyer: { buyerId: 'b2', name: 'Failing' },
      auditRecord: { id: 'a5', action: 'BUYER_PROFILE_CREATED', entityId: 'b2' }
    }),
    /simulated commit failure/
  );
  assert.strictEqual(failingStore.data.buyers.records.length, 1);
  assert.strictEqual(failingStore.data.audit.records.length, 0);

  console.log('Buyer profile command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
