const assert = require('assert');
const {
  decisionIntelligence,
  normalizeEvidenceStatus,
  isUnresolvedEvidenceStatus
} = require('./decision-intelligence');

const evidenceIntel = { freshness: [], conflicts: { conflictCount: 0 } };
const assessment = { decision: 'HOLD' };

function summarize(statuses) {
  const evidence = statuses.map((status, index) => ({
    id: 'evidence-' + index,
    dimension: 'TITLE',
    status
  }));
  return decisionIntelligence('property-1', {}, evidence, assessment, evidenceIntel);
}

// Only an explicit, recognized VERIFIED status may enter whatWeKnow.
const verified = summarize(['VERIFIED']);
assert.strictEqual(verified.whatWeKnow.length, 1);
assert.strictEqual(verified.whatWeKnow[0].status, 'VERIFIED');
assert.strictEqual(verified.whatNeedsVerification.some(item => item.dimension === 'TITLE'), false);

// Recognized non-verified states remain unresolved/unknown, never verified.
for (const status of ['PARTIALLY_VERIFIED', 'UNRESOLVED', 'CONFLICTING', 'NOT_CHECKED']) {
  const result = summarize([status]);
  assert.strictEqual(result.whatWeKnow.length, 0, status + ' must not be presented as verified');
  assert.strictEqual(result.whatNeedsVerification[0].status, status);
}

// Legacy, future, malformed, and missing statuses fail closed to NOT_CHECKED.
for (const status of ['PENDING_REVIEW', 'REJECTED', 'CLEAR', 'FUTURE_STATUS', '', null, undefined]) {
  assert.strictEqual(normalizeEvidenceStatus(status), 'NOT_CHECKED');
  const result = summarize([status]);
  assert.strictEqual(result.whatWeKnow.length, 0, String(status) + ' must not be presented as verified');
  assert.strictEqual(result.whatNeedsVerification[0].status, 'NOT_CHECKED');
}

// A mixed verified + unknown set cannot make the dimension appear verified.
const mixed = summarize(['VERIFIED', 'PENDING_REVIEW']);
assert.strictEqual(mixed.whatWeKnow.length, 0);
assert.strictEqual(mixed.whatNeedsVerification[0].status, 'NOT_CHECKED');

// Report unresolved classification includes every non-verified/unknown state.
assert.strictEqual(isUnresolvedEvidenceStatus('VERIFIED'), false);
for (const status of ['PARTIALLY_VERIFIED', 'UNRESOLVED', 'CONFLICTING', 'NOT_CHECKED',
  'PENDING_REVIEW', 'REJECTED', 'CLEAR', 'FUTURE_STATUS', '', null, undefined]) {
  assert.strictEqual(isUnresolvedEvidenceStatus(status), true, 'Report must retain unresolved status: ' + String(status));
}

assert.strictEqual(summarize([]).whatNeedsVerification.length, 8);
console.log('Decision intelligence evidence-status tests: PASS');
