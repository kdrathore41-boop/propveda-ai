const UNRESOLVED_STATUSES = new Set(['NOT_CHECKED', 'UNRESOLVED', 'CONFLICTING', 'PARTIALLY_VERIFIED']);

function evaluateAssessmentDecision(risks = {}) {
  const unresolved = Object.values(risks).filter(r => UNRESOLVED_STATUSES.has(r?.status || 'NOT_CHECKED')).length;
  const decision = unresolved === 0 ? 'PROCEED'
    : unresolved <= 2 ? 'PROCEED_AFTER_VERIFICATION'
    : unresolved <= 4 ? 'REVIEW_NEGOTIATE'
    : 'HOLD';
  return { unresolved, decision };
}

module.exports = { evaluateAssessmentDecision, UNRESOLVED_STATUSES };
