'use strict';

const assert = require('assert');
const { createVerificationResultTransaction } = require('./verification-result-transaction');
const { applyResult, applyEvidenceResult } = require('./verification-workflow');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');

(async () => {
  const snapshot = {
    verification_cases: [{ propertyId: 'p1', caseId: 'c1', status: 'IN_REVIEW', evidenceIds: ['e1'], events: [{ type: 'CASE_CREATED', metadata: { source: 'test' } }] }],
    evidence: [{ id: 'e1', propertyId: 'p1', status: 'NOT_CHECKED' }],
    audit: []
  };
  let committed = null;
  const transactionRunner = {
    async run(names, mutate) {
      assert.deepStrictEqual(names, ['verification_cases', 'evidence', 'audit']);
      const records = mutate(snapshot);
      committed = { records };
      return committed;
    }
  };
  const service = createVerificationResultTransaction({
    transactionRunner,
    applyResult,
    applyEvidenceResult,
    createAuditId: () => 'audit-1',
    now: () => '2026-12-31T00:00:00.000Z'
  });

  const output = await service.record({
    propertyId: 'p1', caseId: 'c1', result: 'PARTIALLY_VERIFIED',
    notes: 'Source checked', confidenceImpact: 'LOW', actor: 'REVIEWER'
  });
  assert.strictEqual(committed.records.verification_cases[0].status, 'PARTIALLY_VERIFIED');
  assert.strictEqual(committed.records.verification_cases[0].resultNotes, 'Source checked');
  assert.strictEqual(committed.records.evidence[0].status, 'PARTIALLY_VERIFIED');
  assert.strictEqual(committed.records.evidence[0].verificationMethod, 'HUMAN_REVIEW');
  assert.strictEqual(committed.records.audit[0].action, 'VERIFICATION_RESULT_RECORDED');
  assert.strictEqual(committed.records.audit[0].details.evidenceUpdated, 1);
  assert.strictEqual(snapshot.verification_cases[0].status, 'IN_REVIEW');
  assert.strictEqual(snapshot.verification_cases[0].events.length, 1);
  assert.strictEqual(snapshot.verification_cases[0].events[0].type, 'CASE_CREATED');
  assert.strictEqual(snapshot.evidence[0].status, 'NOT_CHECKED');
  assert.strictEqual(output.status, 'PARTIALLY_VERIFIED');
  assert.deepStrictEqual(output.evidenceUpdate.evidenceIds, ['e1']);

  await assert.rejects(() => service.record({ propertyId: 'missing', caseId: 'c1', result: 'UNVERIFIED' }), /not found/);
  await assert.rejects(() => service.record({ propertyId: 'p1', caseId: 'c1', result: 'UNKNOWN' }), error => error.status === 400);
  await assert.rejects(() => service.record({ propertyId: 'p1', caseId: 'c1', result: 'VERIFIED' }), error => error.status === 403 && error.code === 'REVIEWER_ATTESTATION_REQUIRED');

  const durableData = {
    verification_cases: { records: [{ propertyId: 'p2', caseId: 'c2', status: 'IN_REVIEW', events: [] }], version: 4 },
    evidence: { records: [{ id: 'e2', propertyId: 'p2', status: 'NOT_CHECKED' }], version: 8 },
    audit: { records: [], version: 1 }
  };
  const durableStore = {
    async readCollections(names) {
      return Object.fromEntries(names.map(name => [name, {
        records: JSON.parse(JSON.stringify(durableData[name].records)), version: durableData[name].version
      }]));
    },
    async commitCollections(updates, expected) {
      for (const update of updates) {
        if (durableData[update.collection].version !== expected[update.collection]) {
          const error = new Error('version conflict'); error.status = 409; throw error;
        }
      }
      const versions = {};
      for (const update of updates) {
        durableData[update.collection] = { records: update.records, version: expected[update.collection] + 1 };
        versions[update.collection] = expected[update.collection] + 1;
      }
      return versions;
    }
  };
  const durableRunner = createNarmadaTransactionRunner({ store: durableStore });
  const durableService = createVerificationResultTransaction({
    transactionRunner: durableRunner, applyResult, applyEvidenceResult,
    createAuditId: () => 'audit-2', now: () => '2026-12-31T00:00:00.000Z'
  });
  const durableOutput = await durableService.record({
    propertyId: 'p2', caseId: 'c2', result: 'UNRESOLVED', notes: 'Need more evidence'
  });
  assert.strictEqual(durableOutput.status, 'UNRESOLVED');
  assert.strictEqual(durableData.verification_cases.version, 5);
  assert.strictEqual(durableData.evidence.version, 9);
  assert.strictEqual(durableData.audit.version, 2);
  assert.strictEqual(durableData.audit.records[0].action, 'VERIFICATION_RESULT_RECORDED');

  assert.throws(() => createVerificationResultTransaction({}), /required/);
  console.log('Verification result transaction tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
