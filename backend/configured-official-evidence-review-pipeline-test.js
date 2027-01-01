'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { fingerprint } = require('./provenance');
const { buildReviewAttestationPayload } = require('./review-attestation');
const { validateMapping } = require('./village-identity-registry');
const { ENV_KEYS } = require('./production-review-config');
const { createConfiguredOfficialEvidenceReviewPipeline } = require('./configured-official-evidence-review-pipeline');

function fixture() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const policyVersion = 'synthetic-policy-v1';
  const source = {
    key: 'SYNTHETIC_SOURCE',
    authority: 'Synthetic Government Authority',
    baseUrl: 'https://records.example.gov'
  };
  const reviewer = {
    reviewerId: 'synthetic-reviewer',
    keyId: 'synthetic-key-1',
    enabled: true,
    status: 'ACTIVE',
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: '2028-01-01T00:00:00.000Z',
    publicKeyPem
  };
  const env = {
    [ENV_KEYS.sourceRegistry]: JSON.stringify([source]),
    [ENV_KEYS.trustedSourcePolicies]: JSON.stringify([{
      sourceKey: source.key,
      enabled: true,
      allowedOrigins: ['https://records.example.gov']
    }]),
    [ENV_KEYS.reviewers]: JSON.stringify([reviewer]),
    [ENV_KEYS.policyVersion]: policyVersion
  };
  const recordPayload = {
    districtLgdCode: 'TEST-D',
    tehsilLgdCode: 'TEST-T',
    villageLgdCode: 'TEST-V',
    officialName: 'Synthetic Village'
  };
  const evidence = {
    sourceType: 'GOVERNMENT_OFFICIAL',
    sourceKey: source.key,
    sourceAuthority: source.authority,
    sourceReference: 'SYNTHETIC-REF-001',
    sourceUrl: 'https://records.example.gov/villages/TEST-V',
    reportDate: new Date().toISOString(),
    retrievedAt: new Date().toISOString(),
    recordPayload,
    recordFingerprint: fingerprint(recordPayload)
  };
  const mapping = {
    districtLgdCode: 'TEST-D',
    tehsilLgdCode: 'TEST-T',
    villageLgdCode: 'TEST-V',
    officialName: 'Synthetic Village',
    evidence
  };
  const attestation = {
    reviewerId: reviewer.reviewerId,
    keyId: reviewer.keyId,
    algorithm: 'Ed25519',
    reviewedAt: new Date().toISOString(),
    policyVersion
  };
  attestation.signature = crypto.sign(
    null,
    Buffer.from(JSON.stringify(buildReviewAttestationPayload(evidence, mapping, attestation)), 'utf8'),
    privateKey
  ).toString('base64');
  evidence.reviewAttestation = attestation;
  return { env, evidence, mapping };
}

const valid = fixture();
const built = createConfiguredOfficialEvidenceReviewPipeline(valid.env);
const checks = [
  ['valid synthetic config builds pipeline', built.configured === true && built.pipeline !== null],
  ['valid synthetic signed evidence reaches VERIFIED validation',
    validateMapping(valid.mapping, { isTrustedOfficialEvidence: built.pipeline.isTrustedOfficialEvidence }).status === 'VERIFIED'],
  ['tampered village code is rejected',
    validateMapping(valid.mapping, {
      isTrustedOfficialEvidence: built.pipeline.isTrustedOfficialEvidence
    }).status === 'VERIFIED' &&
    built.pipeline.isTrustedOfficialEvidence(valid.evidence, { ...valid.mapping, villageLgdCode: 'TAMPERED' }) === false],
  ['missing environment fails closed without pipeline', (() => {
    const result = createConfiguredOfficialEvidenceReviewPipeline({});
    return result.configured === false && result.pipeline === null;
  })()],
  ['invalid source policy fails closed without pipeline', (() => {
    const env = { ...valid.env };
    env[ENV_KEYS.trustedSourcePolicies] = JSON.stringify([{
      sourceKey: 'SYNTHETIC_SOURCE', enabled: false,
      allowedOrigins: ['https://records.example.gov']
    }]);
    const result = createConfiguredOfficialEvidenceReviewPipeline(env);
    return result.configured === false && result.pipeline === null;
  })()],
  ['tampered evidence fails cryptographic verification', (() => {
    const tampered = { ...valid.evidence, sourceReference: 'CHANGED' };
    return built.pipeline.isTrustedOfficialEvidence(tampered, valid.mapping) === false;
  })()]
];

for (const [name, passed] of checks) {
  console.log((passed ? 'PASS: ' : 'FAIL: ') + name);
  assert.ok(passed, name);
}
console.log('Configured official evidence review pipeline tests passed: ' + checks.length);
