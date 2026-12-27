'use strict';

const crypto = require('crypto');
const { fingerprint } = require('./provenance');

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, key) => {
      out[key] = stable(value[key]);
      return out;
    }, {});
  }
  return value;
}

function mappingIdentity(mapping = {}) {
  return {
    districtLgdCode: String(mapping.districtLgdCode || ''),
    tehsilLgdCode: String(mapping.tehsilLgdCode || ''),
    villageLgdCode: String(mapping.villageLgdCode || ''),
    officialName: String(mapping.officialName || ''),
    aliases: Array.isArray(mapping.aliases) ? mapping.aliases.map(String).sort() : []
  };
}

// This exact, domain-separated payload must be signed by the reviewer's Ed25519 private key.
function buildReviewAttestationPayload(attestation = {}, evidence = {}, mapping = {}) {
  return stable({
    purpose: 'NARMADA_X_AI_OFFICIAL_EVIDENCE_REVIEW_V1',
    reviewerId: String(attestation.reviewerId || ''),
    reviewedAt: String(attestation.reviewedAt || ''),
    policyVersion: String(attestation.policyVersion || ''),
    sourceKey: String(evidence.sourceKey || ''),
    sourceAuthority: String(evidence.sourceAuthority || ''),
    sourceReference: String(evidence.sourceReference || ''),
    sourceUrl: String(evidence.sourceUrl || ''),
    reportDate: String(evidence.reportDate || ''),
    retrievedAt: String(evidence.retrievedAt || ''),
    recordFingerprint: String(evidence.recordFingerprint || ''),
    mappingFingerprint: fingerprint(mappingIdentity(mapping))
  });
}

function createEd25519ReviewAttestationVerifier({ reviewerPublicKeys = {} } = {}) {
  return function verifyReviewAttestation(attestation = {}, evidence = {}, mapping = {}) {
    try {
      const reviewerId = String(attestation.reviewerId || '');
      const reviewer = reviewerPublicKeys[reviewerId];
      if (!reviewer || reviewer.enabled !== true) return false;
      if (!String(reviewer.publicKeyPem || '').trim()) return false;

      const policyVersion = String(attestation.policyVersion || '');
      if (!Array.isArray(reviewer.policyVersions) ||
          !reviewer.policyVersions.includes(policyVersion)) return false;

      const signatureText = String(attestation.signature || '');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signatureText)) return false;
      const signature = Buffer.from(signatureText, 'base64');
      if (signature.length !== 64 || signature.toString('base64') !== signatureText) return false;

      const payload = buildReviewAttestationPayload(attestation, evidence, mapping);
      return crypto.verify(
        null,
        Buffer.from(JSON.stringify(payload), 'utf8'),
        reviewer.publicKeyPem,
        signature
      ) === true;
    } catch (_) {
      return false;
    }
  };
}

module.exports = {
  mappingIdentity,
  buildReviewAttestationPayload,
  createEd25519ReviewAttestationVerifier
};
