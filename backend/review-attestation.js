'use strict';

const crypto = require('crypto');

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

function buildReviewAttestationPayload(evidence = {}, mapping = {}, attestation = {}) {
  return stable({
    schema: 'NARMADA_X_REVIEW_ATTESTATION_V1',
    reviewerId: attestation.reviewerId,
    keyId: attestation.keyId,
    reviewedAt: attestation.reviewedAt,
    policyVersion: attestation.policyVersion,
    evidence: {
      sourceKey: evidence.sourceKey,
      sourceAuthority: evidence.sourceAuthority,
      sourceReference: evidence.sourceReference,
      sourceUrl: evidence.sourceUrl,
      reportDate: evidence.reportDate,
      retrievedAt: evidence.retrievedAt,
      recordFingerprint: evidence.recordFingerprint
    },
    mapping: {
      districtLgdCode: mapping.districtLgdCode,
      tehsilLgdCode: mapping.tehsilLgdCode,
      villageLgdCode: mapping.villageLgdCode,
      officialName: mapping.officialName
    }
  });
}

function createEd25519ReviewAttestationVerifier({ reviewers = [], policyVersion } = {}) {
  const keys = new Map(
    (Array.isArray(reviewers) ? reviewers : [])
      .filter(item => item && item.reviewerId && item.keyId && item.publicKeyPem)
      .map(item => [String(item.reviewerId) + ':' + String(item.keyId), item])
  );

  return function verifyReviewAttestation(attestation, evidence, mapping) {
    try {
      if (!attestation || attestation.algorithm !== 'Ed25519') return false;
      if (!policyVersion || attestation.policyVersion !== policyVersion) return false;
      const reviewer = keys.get(String(attestation.reviewerId || '') + ':' + String(attestation.keyId || ''));
      if (!reviewer || reviewer.enabled !== true || reviewer.status !== 'ACTIVE') return false;
      const validFrom = Date.parse(reviewer.validFrom);
      const validUntil = Date.parse(reviewer.validUntil);
      const reviewedAt = Date.parse(attestation.reviewedAt);
      const now = Date.now();
      if (!Number.isFinite(validFrom) || !Number.isFinite(validUntil) ||
          validFrom >= validUntil || !Number.isFinite(reviewedAt) ||
          reviewedAt < validFrom || reviewedAt > validUntil ||
          now < validFrom || now > validUntil) return false;
      if (typeof attestation.signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(attestation.signature)) return false;

      const signature = Buffer.from(attestation.signature, 'base64');
      if (!signature.length || signature.toString('base64') !== attestation.signature) return false;

      const payload = buildReviewAttestationPayload(evidence, mapping, attestation);
      return crypto.verify(
        null,
        Buffer.from(JSON.stringify(payload), 'utf8'),
        crypto.createPublicKey(reviewer.publicKeyPem),
        signature
      ) === true;
    } catch (_) {
      return false;
    }
  };
}

module.exports = { buildReviewAttestationPayload, createEd25519ReviewAttestationVerifier };
