const REQUIRED_DIMENSIONS = Object.freeze([
  'TITLE',
  'LEGAL',
  'FINANCIAL',
  'PLANNING',
  'INFRASTRUCTURE',
  'WATER',
  'DOCUMENT',
  'PROJECT'
]);

// Only an explicit VERIFIED result is sufficient to clear a required dimension.
// Unknown, missing, malformed, or future statuses fail closed.
const UNRESOLVED_STATUSES = new Set([
  'NOT_CHECKED',
  'UNRESOLVED',
  'CONFLICTING',
  'PARTIALLY_VERIFIED',
  'UNKNOWN',
  'CLEAR'
]);

function evaluateAssessmentDecision(risks = {}) {
  const assessment = risks && typeof risks === 'object' && !Array.isArray(risks)
    ? risks
    : {};

  const unresolved = REQUIRED_DIMENSIONS.filter(dimension => {
    const status = assessment[dimension]?.status;
    return typeof status !== 'string' || status !== 'VERIFIED';
  }).length;

  const decision = unresolved === 0 ? 'PROCEED'
    : unresolved <= 2 ? 'PROCEED_AFTER_VERIFICATION'
    : unresolved <= 4 ? 'REVIEW_NEGOTIATE'
    : 'HOLD';

  return { unresolved, decision };
}

module.exports = {
  evaluateAssessmentDecision,
  UNRESOLVED_STATUSES,
  REQUIRED_DIMENSIONS
};
