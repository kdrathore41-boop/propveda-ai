'use strict';

const assert = require('assert');
const { createVerificationResultTransaction } = require('./verification-result-transaction');

(async () => {
  const snapshot = {
    verification_cases: [{ propertyId: 'p1', caseId: 'c1', status: 'IN_REVIEW' }],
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
    applyResult(row, result, notes, impact, actor) {
      row.status = result;
      row.notes = notes;
      row.confidenceImpact = impact;
      row.actor = actor;
    },
    applyEvidenceResult(evidence, row, result) {
      const target = evidence.find(item => item.id === 'e1');
      target.status = result;
      return { evidenceIds: ['e1'], updatedCount: 1 };
    },
    createAuditId: () => 'audit-1',
    now: () => '2026-12-31T00:00:00.000Z'
  });

  const output = await service.record({
    propertyId: 'p1', caseId: 'c1', result: 'PARTIALLY_VERIFIED',
    notes: 'Source checked', confidenceImpact: 'LOWER', actor: 'REVIEWER'
  });
  assert.strictEqual(committed.records.verification_cases[0].status, 'PARTIALLY_VERIFIED');
  assert.strictEqual(committed.records.evidence[0].status, 'PARTIALLY_VERIFIED');
  assert.strictEqual(committed.records.audit[0].action, 'VERIFICATION_RESULT_RECORDED');
  assert.strictEqual(committed.records.audit[0].details.evidenceUpdated, 1);
  assert.strictEqual(snapshot.verification_cases[0].status, 'IN_REVIEW');
  assert.strictEqual(snapshot.evidence[0].status, 'NOT_CHECKED');
  assert.strictEqual(output.status, 'PARTIALLY_VERIFIED');

  await assert.rejects(() => service.record({ propertyId: 'missing', caseId: 'c1', result: 'UNRESOLVED' }), /not found/);
  assert.throws(() => createVerificationResultTransaction({}), /required/);
  console.log('Verification result transaction tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
