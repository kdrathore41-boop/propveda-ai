'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { fingerprint } = require('./provenance');
const { buildReviewAttestationPayload } = require('./review-attestation');
const { createOfficialEvidenceReviewPipeline } = require('./official-evidence-review-pipeline');

function run() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const policyVersion = 'synthetic-review-policy-v1';
  const source = {
    key: 'SYNTHETIC_GOV_SOURCE',
    authority: 'Synthetic Government Authority',
    baseUrl: 'https://records.example.gov'
  };
  const sourcePolicy = {
    sourceKey: source.key,
    enabled: true,
    allowedOrigins: ['https://records.example.gov']
  };
  const reviewer = {
    reviewerId: 'synthetic-reviewer',
    keyId: 'synthetic-key-1',
    publicKeyPem,
    enabled: true,
    status: 'ACTIVE',
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: '2028-01-01T00:00:00.000Z'
  };
  const recordPayload = {
    districtLgdCode: 'TEST-D',
    tehsilLgdCode: 'TEST-T',
    villageLgdCode: 'TEST-V',
    officialName: 'Synthetic Village'
  };
  const evidence = {
    sourceKey: source.key,
    sourceAuthority: source.authority,
    sourceReference: 'SYNTHETIC-REF-001',
    sourceUrl: 'https://records.example.gov/villages/TEST-V',
    reportDate: '2026-12-27T08:00:00.000Z',
    retrievedAt: '2026-12-27T08:01:00.000Z',
    recordPayload,
    recordFingerprint: fingerprint(recordPayload)
  };
  const mapping = {
    districtLgdCode: 'TEST-D',
    tehsilLgdCode: 'TEST-T',
    villageLgdCode: 'TEST-V',
    officialName: 'Synthetic Village'
  };
  const attestation = {
    reviewerId: reviewer.reviewerId,
    keyId: reviewer.keyId,
    algorithm: 'Ed25519',
    reviewedAt: '2026-12-27T08:02:00.000Z',
    policyVersion
  };
  attestation.signature = crypto.sign(
    null,
    Buffer.from(JSON.stringify(buildReviewAttestationPayload(evidence, mapping, attestation)), 'utf8'),
    privateKey
  ).toString('base64');
  evidence.reviewAttestation = attestation;

  const pipeline = createOfficialEvidenceReviewPipeline({
    sourceRegistry: [source],
    trustedSourcePolicies: [sourcePolicy],
    reviewers: [reviewer],
    policyVersion
  });

  const checks = [];
  checks.push(['valid synthetic signed evidence passes full pipeline',
    pipeline.isTrustedOfficialEvidence(evidence, mapping) === true]);
  checks.push(['tampered source reference fails full pipeline',
    pipeline.isTrustedOfficialEvidence({ ...evidence, sourceReference: 'TAMPERED' }, mapping) === false]);
  checks.push(['tampered village code fails full pipeline',
    pipeline.isTrustedOfficialEvidence(evidence, { ...mapping, villageLgdCode: 'OTHER' }) === false]);
  checks.push(['unknown reviewer fails closed',
    createOfficialEvidenceReviewPipeline({
      sourceRegistry: [source],
      trustedSourcePolicies: [sourcePolicy],
      reviewers: [],
      policyVersion
    }).isTrustedOfficialEvidence(evidence, mapping) === false]);
  checks.push(['disabled source policy fails closed',
    createOfficialEvidenceReviewPipeline({
      sourceRegistry: [source],
      trustedSourcePolicies: [{ ...sourcePolicy, enabled: false }],
      reviewers: [reviewer],
      policyVersion
    }).isTrustedOfficialEvidence(evidence, mapping) === false]);

  for (const [name, passed] of checks) {
    console.log((passed ? 'PASS: ' : 'FAIL: ') + name);
    assert.ok(passed, name);
  }
  console.log('Official evidence review pipeline tests passed: ' + checks.length);
  return checks.length;
}

if (require.main === module) run();
module.exports = { run };
