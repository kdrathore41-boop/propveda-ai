const assert = require('assert');
const { buildMortgageClosureReadiness, REQUIRED_STAGES } = require('./mortgage-closure-readiness');

const empty = buildMortgageClosureReadiness([]);
assert.strictEqual(empty.state, 'NOT_CHECKED');
assert.strictEqual(empty.blocker, false);
assert.strictEqual(empty.stages.length, REQUIRED_STAGES.length);

const partial = buildMortgageClosureReadiness([
  { id:'repayment-1', dimension:'MORTGAGE_CLOSURE', closureStage:'LOAN_REPAYMENT', status:'VERIFIED', source:'Lender' }
]);
assert.strictEqual(partial.state, 'PARTIALLY_SUPPORTED');
assert.strictEqual(partial.blocker, true);
assert.strictEqual(partial.supportedStageCount, 1);

const completeEvidence = REQUIRED_STAGES.map((stage, index) => ({
  id:'mortgage-'+index, dimension:'MORTGAGE_CLOSURE', closureStage:stage.key,
  status:'VERIFIED', source:'Official record'
}));
const complete = buildMortgageClosureReadiness(completeEvidence);
assert.strictEqual(complete.state, 'SUPPORTED');
assert.strictEqual(complete.blocker, false);
assert.strictEqual(complete.supportedStageCount, 4);

const conflict = buildMortgageClosureReadiness([
  { id:'conflict-1', dimension:'MORTGAGE_CLOSURE', closureStage:'REGISTRATION_FILING', status:'CONFLICTING' }
]);
assert.strictEqual(conflict.state, 'CONFLICTING');
assert.strictEqual(conflict.blocker, true);

const notVerified = buildMortgageClosureReadiness([
  { id:'receipt-1', dimension:'MORTGAGE_CLOSURE', closureStage:'LOAN_REPAYMENT', status:'NOT_CHECKED' }
]);
assert.strictEqual(notVerified.state, 'PARTIALLY_SUPPORTED');
assert.strictEqual(notVerified.stages[0].state, 'NOT_CHECKED');

const { buildTransactionReadiness } = require('./transaction-readiness');
const report = buildTransactionReadiness({
  property:{ id:'prop-test', propertyId:'PV-TEST' },
  evidence:[{ id:'repayment-api', dimension:'MORTGAGE_CLOSURE', closureStage:'LOAN_REPAYMENT', status:'VERIFIED', source:'Lender' }],
  documents:[], gis:[], buyerAssistant:null, decisionIntelligence:null
});
assert.strictEqual(report.mortgageClosure.state, 'PARTIALLY_SUPPORTED');
assert(report.blockers.some(item => item.dimension === 'MORTGAGE_CLOSURE'));
assert.strictEqual(report.readiness.totalDimensions, 8);

console.log('Mortgage closure readiness tests: 6/6 PASS');
