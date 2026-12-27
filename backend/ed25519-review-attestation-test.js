'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { fingerprint } = require('./provenance');
const {
  buildReviewAttestationPayload,
  createEd25519ReviewAttestationVerifier
} = require('./ed25519-review-attestation');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
const mapping = {
  districtLgdCode: 'TEST-D',
  tehsilLgdCode: 'TEST-T',
  villageLgdCode: 'TEST-V',
  officialName: 'Synthetic Village'
};
const payload = { villageCode: 'TEST-V', officialName: 'Synthetic Village' };
const evidence = {
  sourceKey: 'TEST_GOV_SOURCE',
  sourceAuthority: 'Synthetic Government Authority',
  sourceReference: 'SYNTHETIC-REF-001',
  sourceUrl: 'https://records.example.gov/villages/TEST-V',
  reportDate: '2026-12-27T08:00:00.000Z',
  retrievedAt: '2026-12-27T08:01:00.000Z',
  recordPayload: payload,
  recordFingerprint: fingerprint(payload)
};
const attestation = {
  reviewerId: 'internal-reviewer-1',
  reviewedAt: '2026-12-27T08:02:00.000Z',
  policyVersion: 'internal-review-v1',
  signature: ''
};

function signedFixture(overrides = {}) {
  const currentEvidence = { ...evidence, ...(overrides.evidence || {}) };
  const currentMapping = { ...mapping, ...(overrides.mapping || {}) };
  const currentAttestation = { ...attestation, ...(overrides.attestation || {}) };
  const signedPayload = buildReviewAttestationPayload(
    currentAttestation,
    currentEvidence,
    currentMapping
  );
  currentAttestation.signature = crypto.sign(
    null,
    Buffer.from(JSON.stringify(signedPayload), 'utf8'),
    privateKey
  ).toString('base64');
  return { evidence: currentEvidence, mapping: currentMapping, attestation: currentAttestation };
}

function run() {
  let checks = 0;
  const pass = (condition, message) => {
    assert.ok(condition, message);
    checks += 1;
  };
  const verifier = createEd25519ReviewAttestationVerifier({
    reviewerPublicKeys: {
      'internal-reviewer-1': {
        enabled: true,
        publicKeyPem,
        policyVersions: ['internal-review-v1']
      }
    }
  });

  const valid = signedFixture();
  pass(verifier(valid.attestation, valid.evidence, valid.mapping) === true,
    'valid Ed25519 reviewer signature should pass');

  pass(verifier(valid.attestation, { ...valid.evidence, sourceReference: 'TAMPERED' }, valid.mapping) === false,
    'evidence change after signing must fail');
  pass(verifier(valid.attestation, valid.evidence, { ...valid.mapping, villageLgdCode: 'OTHER' }) === false,
    'mapping change after signing must fail');

  const unknownReviewer = createEd25519ReviewAttestationVerifier({ reviewerPublicKeys: {} });
  pass(unknownReviewer(valid.attestation, valid.evidence, valid.mapping) === false,
    'unknown reviewer must fail');

  const disabledReviewer = createEd25519ReviewAttestationVerifier({
    reviewerPublicKeys: {
      'internal-reviewer-1': { enabled: false, publicKeyPem, policyVersions: ['internal-review-v1'] }
    }
  });
  pass(disabledReviewer(valid.attestation, valid.evidence, valid.mapping) === false,
    'disabled reviewer key must fail');

  const wrongPolicy = createEd25519ReviewAttestationVerifier({
    reviewerPublicKeys: {
      'internal-reviewer-1': { enabled: true, publicKeyPem, policyVersions: ['internal-review-v2'] }
    }
  });
  pass(wrongPolicy(valid.attestation, valid.evidence, valid.mapping) === false,
    'unapproved policy version must fail');

  pass(verifier({ ...valid.attestation, signature: 'not-a-signature' }, valid.evidence, valid.mapping) === false,
    'malformed signature must fail');

  const changedSignature = { ...valid.attestation, signature: Buffer.alloc(64, 7).toString('base64') };
  pass(verifier(changedSignature, valid.evidence, valid.mapping) === false,
    'invalid cryptographic signature must fail');

  const missingKey = createEd25519ReviewAttestationVerifier({
    reviewerPublicKeys: {
      'internal-reviewer-1': { enabled: true, policyVersions: ['internal-review-v1'] }
    }
  });
  pass(missingKey(valid.attestation, valid.evidence, valid.mapping) === false,
    'missing public key must fail closed');

  console.log('Ed25519 review attestation tests passed: ' + checks);
  return checks;
}

if (require.main === module) run();

module.exports = { run };
