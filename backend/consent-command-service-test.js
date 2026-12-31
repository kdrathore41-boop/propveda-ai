'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createConsentCommandService } = require('./consent-command-service');

function makeStore() {
  const data = {
    users: { records: [{ id: 'u1' }], version: 1 },
    consents: { records: [], version: 1 },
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
  const service = createConsentCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.grantConsent({
    consent: { id: 'c1', userId: 'u1', purpose: 'CALLBACK', granted: true, grantedAt: '2026-12-31T00:00:00.000Z' },
    crmEvent: { id: 'e1', type: 'CONSENT_GRANTED', entityId: 'u1' },
    auditRecord: { id: 'a1', action: 'CONSENT_GRANTED', entityId: 'u1' }
  });
  assert.deepStrictEqual(store.commits[0].map(x => x.collection), ['audit', 'consents', 'crm_events']);
  assert.strictEqual(store.data.consents.records[0].id, 'c1');
  assert.strictEqual(store.data.audit.records[0].action, 'CONSENT_GRANTED');

  await service.withdrawConsent({
    consentId: 'c1', withdrawnAt: '2026-12-31T01:00:00.000Z',
    crmEvent: { id: 'e2', type: 'CONSENT_WITHDRAWN', entityId: 'u1' },
    auditRecord: { id: 'a2', action: 'CONSENT_WITHDRAWN', entityId: 'u1' }
  });
  assert.strictEqual(store.data.consents.records[0].withdrawnAt, '2026-12-31T01:00:00.000Z');
  assert.strictEqual(store.data.crm_events.records.at(-1).type, 'CONSENT_WITHDRAWN');
  assert.strictEqual(store.data.audit.records.at(-1).action, 'CONSENT_WITHDRAWN');

  const before = store.commits.length;
  await assert.rejects(() => service.grantConsent({
    consent: { id: 'c2', userId: 'missing', purpose: 'CALLBACK', granted: true },
    crmEvent: { id: 'e3', type: 'CONSENT_GRANTED', entityId: 'missing' },
    auditRecord: { id: 'a3', action: 'CONSENT_GRANTED', entityId: 'missing' }
  }), error => error.status === 404);
  await assert.rejects(() => service.withdrawConsent({
    consentId: 'missing',
    crmEvent: { id: 'e4', type: 'CONSENT_WITHDRAWN', entityId: 'u1' },
    auditRecord: { id: 'a4', action: 'CONSENT_WITHDRAWN', entityId: 'u1' }
  }), error => error.status === 404);
  assert.strictEqual(store.commits.length, before);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createConsentCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(() => failingService.grantConsent({
    consent: { id: 'c9', userId: 'u1', purpose: 'CALLBACK', granted: true },
    crmEvent: { id: 'e9', type: 'CONSENT_GRANTED', entityId: 'u1' },
    auditRecord: { id: 'a9', action: 'CONSENT_GRANTED', entityId: 'u1' }
  }), /simulated commit failure/);
  assert.strictEqual(failingStore.data.consents.records.length, 0);
  assert.strictEqual(failingStore.data.crm_events.records.length, 0);
  assert.strictEqual(failingStore.data.audit.records.length, 0);

  console.log('Consent command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
