'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { fingerprint } = require('./provenance');
const { buildReviewAttestationPayload, createEd25519ReviewAttestationVerifier } = require('./review-attestation');

function run() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const policyVersion = 'narmada-x-review-v1';
  const reviewer = {
    reviewerId: 'owner-reviewer-001', keyId: 'owner-key-001', publicKeyPem, enabled: true,
    status: 'ACTIVE', validFrom: '2026-01-01T00:00:00.000Z', validUntil: '2028-01-01T00:00:00.000Z'
  };
  const evidence = {
    sourceKey: 'MP_LGD_DIRECTORY',
    sourceAuthority: 'Ministry of Panchayati Raj, Government of India',
    sourceReference: 'SYNTHETIC-REFERENCE-001',
    sourceUrl: 'https://lgdirectory.gov.in/example',
    reportDate: '2026-12-27T08:00:00.000Z',
    retrievedAt: '2026-12-27T08:05:00.000Z',
    recordPayload: { villageCode: 'TEST-001', villageName: 'Synthetic Village' }
  };
  evidence.recordFingerprint = fingerprint(evidence.recordPayload);
  const mapping = {
    districtLgdCode: 'TEST-DISTRICT',
    tehsilLgdCode: 'TEST-SUBDISTRICT',
    villageLgdCode: 'TEST-001',
    officialName: 'Synthetic Village'
  };
  const attestation = {
    reviewerId: reviewer.reviewerId,
    keyId: reviewer.keyId,
    algorithm: 'Ed25519',
    reviewedAt: '2026-12-27T08:10:00.000Z',
    policyVersion
  };
  attestation.signature = crypto.sign(
    null,
    Buffer.from(JSON.stringify(buildReviewAttestationPayload(evidence, mapping, attestation)), 'utf8'),
    privateKey
  ).toString('base64');

  const verify = createEd25519ReviewAttestationVerifier({ reviewers: [reviewer], policyVersion });
  let checks = 0;
  const pass = (condition, message) => { assert.ok(condition, message); checks += 1; };

  pass(verify(attestation, evidence, mapping) === true, 'valid Ed25519 review signature should pass');
  pass(verify(attestation, { ...evidence, sourceReference: 'TAMPERED' }, mapping) === false, 'evidence tampering must fail');
  pass(verify(attestation, evidence, { ...mapping, villageLgdCode: 'OTHER' }) === false, 'mapping tampering must fail');
  pass(verify({ ...attestation, signature: Buffer.from('invalid').toString('base64') }, evidence, mapping) === false, 'invalid signature must fail');
  pass(verify({ ...attestation, reviewerId: 'unknown-reviewer' }, evidence, mapping) === false, 'unknown reviewer must fail');
  pass(verify({ ...attestation, algorithm: 'RSA' }, evidence, mapping) === false, 'unexpected algorithm must fail');
  pass(createEd25519ReviewAttestationVerifier({ reviewers: [{ ...reviewer, enabled: false }], policyVersion })(attestation, evidence, mapping) === false, 'disabled reviewer key must fail');
  pass(createEd25519ReviewAttestationVerifier({ reviewers: [{ ...reviewer, status: 'REVOKED', enabled: false, revokedAt: '2026-12-27T08:11:00.000Z', revokedBy: 'owner-reviewer-001', revocationReason: 'KEY_COMPROMISE' }], policyVersion })(attestation, evidence, mapping) === false, 'revoked reviewer key must fail');
  pass(createEd25519ReviewAttestationVerifier({ reviewers: [{ ...reviewer, validUntil: '2026-12-27T08:00:00.000Z' }], policyVersion })(attestation, evidence, mapping) === false, 'expired reviewer key must fail');
  pass(createEd25519ReviewAttestationVerifier({ reviewers: [{ ...reviewer, validFrom: '2026-12-27T08:11:00.000Z' }], policyVersion })(attestation, evidence, mapping) === false, 'not-yet-valid reviewer key must fail');
  pass(createEd25519ReviewAttestationVerifier({ reviewers: [reviewer], policyVersion: 'different-policy' })(attestation, evidence, mapping) === false, 'policy version mismatch must fail');

  console.log('Ed25519 review attestation tests passed: ' + checks);
  return checks;
}

if (require.main === module) run();
module.exports = { run };
