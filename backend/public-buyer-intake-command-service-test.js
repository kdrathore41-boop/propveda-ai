'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createPublicBuyerIntakeCommandService } = require('./public-buyer-intake-command-service');

function makeStore() {
  const data = {
    users: { records: [], version: 1 },
    buyers: { records: [], version: 1 },
    consents: { records: [], version: 1 },
    lead_submissions: { records: [], version: 1 },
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
  const user = { id: 'u1', name: 'A Buyer', contact: '9876543210', email: 'buyer@example.com',
    purpose: 'INVESTMENT', budget: 2500000, areas: ['Barela'], riskPreference: 'UNKNOWN',
    createdAt: '2026-12-31T00:00:00.000Z', updatedAt: '2026-12-31T00:00:00.000Z' };
  const buyer = { buyerId: 'b1', name: 'A Buyer', budgetMax: 2500000,
    locations: ['Barela'], propertyTypes: ['PLOT'], purpose: 'INVESTMENT',
    timeline: 'WITHIN_30_DAYS', priorities: [], createdAt: user.createdAt };
  const consent = { id: 'c1', userId: 'u1', purpose: 'PROPERTY_MATCHING_AND_CALLBACK',
    granted: true, channel: 'PUBLIC_WEB_FORM', policyVersion: '1.0',
    grantedAt: user.createdAt, withdrawnAt: null };
  const lead = { leadId: 'l1', crmUserId: 'u1', buyerId: 'b1', name: 'A Buyer',
    phone: user.contact, consentId: 'c1', consentGrantedAt: consent.grantedAt,
    source: 'PROPVEDA_PUBLIC_FORM', status: 'NEW', createdAt: user.createdAt };
  const crmEvent = { id: 'e1', type: 'QUALIFIED_BUYER_LEAD_RECEIVED', entityId: 'l1',
    payload: { crmUserId: 'u1', buyerId: 'b1' }, createdAt: user.createdAt };
  const auditRecord = { id: 'a1', action: 'PUBLIC_BUYER_LEAD_RECEIVED', entityId: 'l1',
    details: { crmUserId: 'u1', buyerId: 'b1', consentId: 'c1' }, createdAt: user.createdAt };
  return { user, buyer, consent, lead, crmEvent, auditRecord, ...overrides };
}

(async () => {
  const store = makeStore();
  const service = createPublicBuyerIntakeCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.submitIntake(input());
  assert.deepStrictEqual(store.commits[0].map(x => x.collection),
    ['audit', 'buyers', 'consents', 'crm_events', 'lead_submissions', 'users']);
  for (const name of ['users', 'buyers', 'consents', 'lead_submissions', 'crm_events', 'audit']) {
    assert.strictEqual(store.data[name].records.length, 1, name + ' saved exactly once');
  }
  assert.strictEqual(store.data.lead_submissions.records[0].crmUserId, 'u1');
  assert.strictEqual(store.data.audit.records[0].details.consentId, 'c1');

  const existingStore = makeStore();
  existingStore.data.users.records.push({ id: 'existing-u', contact: '+91 9876543210',
    name: 'Old Name', createdAt: '2026-01-01T00:00:00.000Z' });
  const existingService = createPublicBuyerIntakeCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: existingStore })
  });
  await existingService.submitIntake(input());
  assert.strictEqual(existingStore.data.users.records.length, 1);
  assert.strictEqual(existingStore.data.users.records[0].id, 'existing-u');
  assert.strictEqual(existingStore.data.lead_submissions.records[0].crmUserId, 'existing-u');
  assert.strictEqual(existingStore.data.consents.records[0].userId, 'existing-u');

  const before = store.commits.length;
  await assert.rejects(() => service.submitIntake(input({
    consent: { ...input().consent, granted: false }
  })), /matching public buyer consent/);
  await assert.rejects(() => service.submitIntake(input({
    lead: { ...input().lead, buyerId: 'wrong-buyer' }
  })), /matching public buyer lead/);
  await assert.rejects(() => service.submitIntake(input({
    auditRecord: { ...input().auditRecord, entityId: 'wrong-lead' }
  })), /matching public buyer audit/);
  assert.strictEqual(store.commits.length, before);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createPublicBuyerIntakeCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(() => failingService.submitIntake(input()), /simulated commit failure/);
  for (const name of ['users', 'buyers', 'consents', 'lead_submissions', 'crm_events', 'audit']) {
    assert.strictEqual(failingStore.data[name].records.length, 0, name + ' has no partial write');
  }

  console.log('Public buyer intake command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
