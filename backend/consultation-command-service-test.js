'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createConsultationCommandService } = require('./consultation-command-service');

function makeStore() {
  const data = {
    users: { records: [{ id: 'u1' }], version: 1 },
    properties: { records: [{ id: 'p1' }], version: 1 },
    consultations: { records: [], version: 1 },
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

function input(overrides = {}) {
  const consultation = { id: 'c1', userId: 'u1', propertyId: 'p1',
    mode: 'CALLBACK', message: 'Please call', status: 'REQUESTED', createdAt: '2026-12-31T00:00:00.000Z',
    ...overrides };
  return {
    consultation,
    crmEvent: { id: 'e1', type: 'CONSULTATION_REQUESTED', entityId: consultation.id,
      payload: { userId: consultation.userId, propertyId: consultation.propertyId } },
    auditRecord: { id: 'a1', action: 'CONSULTATION_REQUESTED', entityId: consultation.id,
      details: { userId: consultation.userId, propertyId: consultation.propertyId } }
  };
}

(async () => {
  const store = makeStore();
  const service = createConsultationCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.requestConsultation(input());
  assert.deepStrictEqual(store.commits[0].map(x => x.collection),
    ['audit', 'consultations', 'crm_events']);
  assert.strictEqual(store.data.consultations.records[0].userId, 'u1');
  assert.strictEqual(store.data.crm_events.records[0].entityId, 'c1');
  assert.strictEqual(store.data.audit.records[0].action, 'CONSULTATION_REQUESTED');

  const before = store.commits.length;
  await assert.rejects(() => service.requestConsultation(input({ userId: 'missing' })),
    error => error.status === 404);
  await assert.rejects(() => service.requestConsultation(input({ propertyId: 'missing' })),
    error => error.status === 404);
  await assert.rejects(() => service.requestConsultation(input({ id: 'c1' })),
    error => error.status === 409);
  assert.strictEqual(store.commits.length, before);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createConsultationCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(() => failingService.requestConsultation(input()),
    /simulated commit failure/);
  assert.strictEqual(failingStore.data.consultations.records.length, 0);
  assert.strictEqual(failingStore.data.crm_events.records.length, 0);
  assert.strictEqual(failingStore.data.audit.records.length, 0);

  console.log('Consultation command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
