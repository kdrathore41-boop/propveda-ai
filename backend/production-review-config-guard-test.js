'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { validateProductionReviewConfig } = require('./production-review-config-guard');

function fixture() {
  const { publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    sourceRegistry: [{
      key: 'TEST_SOURCE',
      authority: 'Synthetic Authority',
      baseUrl: 'https://records.example.gov'
    }],
    trustedSourcePolicies: [{
      sourceKey: 'TEST_SOURCE',
      enabled: true,
      allowedOrigins: ['https://records.example.gov']
    }],
    reviewers: [{
      reviewerId: 'test-reviewer',
      keyId: 'test-key-1',
      enabled: true,
      status: 'ACTIVE',
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2027-01-01T00:00:00.000Z',
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' })
    }],
    policyVersion: 'test-policy-v1'
  };
}

const valid = fixture();
const checks = [
  ['valid synthetic production config passes', validateProductionReviewConfig(valid).valid === true],
  ['missing policy version fails closed', validateProductionReviewConfig({ ...valid, policyVersion: '' }).valid === false],
  ['disabled source policy fails closed', validateProductionReviewConfig({ ...valid, trustedSourcePolicies: [{ ...valid.trustedSourcePolicies[0], enabled: false }] }).valid === false],
  ['unallowlisted origin fails closed', validateProductionReviewConfig({ ...valid, trustedSourcePolicies: [{ ...valid.trustedSourcePolicies[0], allowedOrigins: [] }] }).valid === false],
  ['HTTP source fails closed', validateProductionReviewConfig({ ...valid, sourceRegistry: [{ ...valid.sourceRegistry[0], baseUrl: 'http://records.example.gov' }] }).valid === false],
  ['unknown source policy fails closed', validateProductionReviewConfig({ ...valid, trustedSourcePolicies: [{ ...valid.trustedSourcePolicies[0], sourceKey: 'UNKNOWN' }] }).valid === false],
  ['private key material is rejected', validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], publicKeyPem: '-----BEGIN PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----' }] }).valid === false],
  ['non-Ed25519 key is rejected', (() => {
    const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    return validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) }] }).valid === false;
  })()],
  ['disabled reviewer does not count as active', validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], enabled: false }] }).valid === false],
  ['revoked key requires complete revocation metadata', validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], status: 'REVOKED', enabled: false }] }).valid === false],
  ['revoked key with metadata is retained but not active', validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], status: 'REVOKED', enabled: false, revokedAt: '2026-12-27T08:00:00.000Z', revokedBy: 'security-admin-1', revocationReason: 'KEY_COMPROMISE' }] }).valid === false],
  ['unknown key status fails closed', validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], status: 'UNKNOWN' }] }).valid === false],
  ['invalid key validity interval fails closed', validateProductionReviewConfig({ ...valid, reviewers: [{ ...valid.reviewers[0], validUntil: '2025-01-01T00:00:00.000Z' }] }).valid === false],
  ['duplicate source policies fail closed', validateProductionReviewConfig({ ...valid, trustedSourcePolicies: [...valid.trustedSourcePolicies, valid.trustedSourcePolicies[0]] }).valid === false]
];

for (const [name, passed] of checks) {
  console.log((passed ? 'PASS: ' : 'FAIL: ') + name);
  assert.ok(passed, name);
}
console.log('Production review config guard tests passed: ' + checks.length);
