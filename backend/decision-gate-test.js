const assert = require('assert');
const { evaluateAssessmentDecision, REQUIRED_DIMENSIONS } = require('./decision-gate');

const dimensions = REQUIRED_DIMENSIONS;
const allVerified = Object.fromEntries(dimensions.map(d => [d, { status: 'VERIFIED' }]));

assert.deepStrictEqual(
  evaluateAssessmentDecision(allVerified),
  { unresolved: 0, decision: 'PROCEED' }
);

const partial = { ...allVerified, TITLE: { status: 'PARTIALLY_VERIFIED' } };
assert.deepStrictEqual(
  evaluateAssessmentDecision(partial),
  { unresolved: 1, decision: 'PROCEED_AFTER_VERIFICATION' }
);

const partialEverywhere = Object.fromEntries(
  dimensions.map(d => [d, { status: 'PARTIALLY_VERIFIED' }])
);
assert.deepStrictEqual(
  evaluateAssessmentDecision(partialEverywhere),
  { unresolved: 8, decision: 'HOLD' }
);

const notChecked = { ...allVerified, LEGAL: { status: 'NOT_CHECKED' } };
assert.notStrictEqual(evaluateAssessmentDecision(notChecked).decision, 'PROCEED');

const conflict = { ...allVerified, TITLE: { status: 'CONFLICTING' } };
assert.notStrictEqual(evaluateAssessmentDecision(conflict).decision, 'PROCEED');

// Fail-safe regression coverage: absent dimensions and unrecognized states cannot pass.
assert.deepStrictEqual(
  evaluateAssessmentDecision({}),
  { unresolved: 8, decision: 'HOLD' }
);

const missingTitle = { ...allVerified };
delete missingTitle.TITLE;
assert.deepStrictEqual(
  evaluateAssessmentDecision(missingTitle),
  { unresolved: 1, decision: 'PROCEED_AFTER_VERIFICATION' }
);

for (const status of ['UNKNOWN', 'CLEAR', 'FUTURE_STATUS', '', null]) {
  const assessment = { ...allVerified, LEGAL: { status } };
  assert.notStrictEqual(
    evaluateAssessmentDecision(assessment).decision,
    'PROCEED',
    `Status ${String(status)} must not clear a required dimension`
  );
}

assert.deepStrictEqual(
  evaluateAssessmentDecision(null),
  { unresolved: 8, decision: 'HOLD' }
);
assert.deepStrictEqual(
  evaluateAssessmentDecision([]),
  { unresolved: 8, decision: 'HOLD' }
);

console.log('Decision gate regression tests: 15 assertions PASS');
