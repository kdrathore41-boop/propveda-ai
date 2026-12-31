'use strict';

const assert = require('node:assert/strict');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createWhatsAppBuyerIntakeCommandService } = require('./whatsapp-buyer-intake-command-service');

function makeStore() {
  const names = ['users','buyers','consents','lead_submissions','crm_events','audit'];
  const data = Object.fromEntries(names.map(name => [name, { records: [], version: 1 }]));
  const commits = [];
  return {
    data, commits,
    async readCollections(keys) {
      return Object.fromEntries(keys.map(key => [key, {
        records: data[key].records.map(row => ({ ...row })), version: data[key].version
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
  const at = '2026-12-31T00:00:00.000Z';
  const senderId = '919876543210';
  const user = { id: 'u1', name: 'A Buyer', contact: '9876543210', purpose: 'INVESTMENT',
    budget: 2500000, areas: ['Barela'], createdAt: at, updatedAt: at };
  const buyer = { buyerId: 'b1', name: user.name, budgetMax: 2500000, locations: ['Barela'], createdAt: at };
  const consent = { id: 'c1', userId: 'u1', purpose: 'PROPERTY_MATCHING_AND_CALLBACK',
    granted: true, channel: 'WHATSAPP', grantedAt: at, withdrawnAt: null,
    evidence: { senderId, consentReply: 'YES' } };
  const lead = { leadId: 'wa_l1', crmUserId: 'u1', buyerId: 'b1', phone: user.contact,
    consentId: 'c1', consentGrantedAt: at, source: 'PROPVEDA_WHATSAPP', status: 'NEW', createdAt: at };
  const crmEvent = { id: 'e1', type: 'QUALIFIED_BUYER_LEAD_RECEIVED', entityId: lead.leadId,
    payload: { crmUserId: 'u1', buyerId: 'b1' }, createdAt: at };
  const auditRecord = { id: 'a1', action: 'WHATSAPP_BUYER_LEAD_RECEIVED', entityId: lead.leadId,
    details: { crmUserId: 'u1', consentId: 'c1' }, createdAt: at };
  return { senderId, user, buyer, consent, lead, crmEvent, auditRecord, ...overrides };
}

(async () => {
  const store = makeStore();
  const service = createWhatsAppBuyerIntakeCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  await service.persistCompletedIntake(input());
  for (const name of ['users','buyers','consents','lead_submissions','crm_events','audit']) {
    assert.equal(store.data[name].records.length, 1, name + ' committed once');
  }
  assert.equal(store.data.lead_submissions.records[0].crmUserId, 'u1');
  assert.equal(store.data.consents.records[0].evidence.senderId, '919876543210');
  assert.equal(store.commits.length, 1);
  await assert.rejects(() => service.persistCompletedIntake(input()), error => error.status === 409);
  assert.equal(store.commits.length, 1, 'duplicate intake does not commit');

  const existing = makeStore();
  existing.data.users.records.push({ id: 'existing-user', contact: '+91 9876543210', name: 'Old' });
  const existingService = createWhatsAppBuyerIntakeCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: existing })
  });
  await existingService.persistCompletedIntake(input());
  assert.equal(existing.data.users.records.length, 1);
  assert.equal(existing.data.users.records[0].id, 'existing-user');
  assert.equal(existing.data.lead_submissions.records[0].crmUserId, 'existing-user');

  const before = store.commits.length;
  await assert.rejects(() => service.persistCompletedIntake(input({
    consent: { ...input().consent, evidence: { senderId: '919999999999' } }
  })), /sender-linked WhatsApp consent/);
  await assert.rejects(() => service.persistCompletedIntake(input({
    lead: { ...input().lead, consentId: 'wrong' }
  })), /matching WhatsApp lead/);
  await assert.rejects(() => service.persistCompletedIntake(input({
    senderId: '123'
  })), /valid WhatsApp sender/);
  assert.equal(store.commits.length, before);
  await assert.rejects(() => service.persistCompletedIntake(input({
    crmEvent: { ...input().crmEvent, id: '' }
  })), /matching CRM and audit records/);
  await assert.rejects(() => service.persistCompletedIntake(input({
    consent: { ...input().consent, id: '' }
  })), /Explicit, sender-linked WhatsApp consent/);
  assert.equal(store.commits.length, before);

  const failed = makeStore();
  failed.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failedService = createWhatsAppBuyerIntakeCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failed })
  });
  await assert.rejects(() => failedService.persistCompletedIntake(input()), /simulated commit failure/);
  for (const name of ['users','buyers','consents','lead_submissions','crm_events','audit']) {
    assert.equal(failed.data[name].records.length, 0, name + ' remains unchanged');
  }

  console.log('WhatsApp buyer intake command service tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
