'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createCrmContactCommandService } = require('./crm-contact-command-service');

function makeStore() {
  const data = {
    users: { records: [{ id: 'u0', name: 'Existing', contact: '111', createdAt: 'old' }], version: 1 },
    crm_events: { records: [], version: 1 },
    audit: { records: [], version: 1 }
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
  const service = createCrmContactCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.createOrUpdateContact({
    user: { id: 'u1', name: 'New Contact', contact: '222', email: 'new@example.test' },
    crmEvent: { id: 'e1', type: 'CONTACT_CREATED', entityId: 'u1', payload: {}, createdAt: '2026-12-31T00:00:00.000Z' },
    auditRecord: { id: 'a1', action: 'CRM_CONTACT_CREATED', entityId: 'u1' }
  });
  assert.deepStrictEqual(store.commits[0].map(x => x.collection), ['audit', 'crm_events', 'users']);
  assert.strictEqual(store.data.users.records.at(-1).createdAt, '2026-12-31T00:00:00.000Z');
  assert.strictEqual(store.data.crm_events.records.at(-1).type, 'CONTACT_CREATED');
  assert.strictEqual(store.data.audit.records.at(-1).entityId, 'u1');

  const update = await service.createOrUpdateContact({
    user: { id: 'u2', name: 'Renamed', contact: '222' },
    crmEvent: { id: 'e2', type: 'CONTACT_UPDATED', entityId: 'u2', payload: {}, createdAt: '2026-12-31T01:00:00.000Z' }
  });
  assert.strictEqual(store.data.users.records.find(x => x.id === 'u1').name, 'Renamed');
  assert.strictEqual(store.data.users.records.find(x => x.id === 'u1').id, 'u1');
  assert.strictEqual(update.versions.audit, undefined);
  assert.strictEqual(store.data.crm_events.records.at(-1).entityId, 'u1');
  assert.strictEqual(store.data.crm_events.records.at(-1).type, 'CONTACT_UPDATED');

  const before = store.commits.length;
  await assert.rejects(() => service.createOrUpdateContact({
    user: { id: 'u2', name: 'Missing', contact: 'missing' },
    crmEvent: { id: 'e3', type: 'CONTACT_UPDATED', entityId: 'u2' }
  }), error => error.status === 404);
  assert.strictEqual(store.commits.length, before);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createCrmContactCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(() => failingService.createOrUpdateContact({
    user: { id: 'u9', name: 'Fail', contact: '999' },
    crmEvent: { id: 'e9', type: 'CONTACT_CREATED', entityId: 'u9' },
    auditRecord: { id: 'a9', action: 'CRM_CONTACT_CREATED', entityId: 'u9' }
  }), /simulated commit failure/);
  assert.strictEqual(failingStore.data.users.records.length, 1);
  assert.strictEqual(failingStore.data.crm_events.records.length, 0);
  assert.strictEqual(failingStore.data.audit.records.length, 0);

  console.log('CRM contact command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
