'use strict';

const { createEd25519ReviewAttestationVerifier } = require('./review-attestation');
const { createTrustedOfficialEvidenceVerifier } = require('./trusted-official-evidence-verifier');

// Compose the cryptographic reviewer check with the trusted-source evidence checks.
// This factory does not create keys, load secrets, or configure production source policies.
function createOfficialEvidenceReviewPipeline({
  sourceRegistry = [],
  trustedSourcePolicies = [],
  reviewers = [],
  policyVersion
} = {}) {
  const verifyReviewAttestation = createEd25519ReviewAttestationVerifier({
    reviewers,
    policyVersion
  });

  const isTrustedOfficialEvidence = createTrustedOfficialEvidenceVerifier({
    sourceRegistry,
    trustedSourcePolicies,
    verifyReviewAttestation
  });

  return { isTrustedOfficialEvidence, verifyReviewAttestation };
}

module.exports = { createOfficialEvidenceReviewPipeline };
