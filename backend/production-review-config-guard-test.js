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
      validUntil: '2028-01-01T00:00:00.000Z',
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' })
    }],
    policyVersion: 'test-policy-v1'
  };
}

const valid = fixture();
const validationTime = new Date('2027-01-01T00:00:00.000Z');
const validate = config => validateProductionReviewConfig({ ...config, now: validationTime });
const checks = [
  ['valid synthetic production config passes', validate(valid).valid === true],
  ['missing policy version fails closed', validate({ ...valid, policyVersion: '' }).valid === false],
  ['disabled source policy fails closed', validate({ ...valid, trustedSourcePolicies: [{ ...valid.trustedSourcePolicies[0], enabled: false }] }).valid === false],
  ['unallowlisted origin fails closed', validate({ ...valid, trustedSourcePolicies: [{ ...valid.trustedSourcePolicies[0], allowedOrigins: [] }] }).valid === false],
  ['HTTP source fails closed', validate({ ...valid, sourceRegistry: [{ ...valid.sourceRegistry[0], baseUrl: 'http://records.example.gov' }] }).valid === false],
  ['unknown source policy fails closed', validate({ ...valid, trustedSourcePolicies: [{ ...valid.trustedSourcePolicies[0], sourceKey: 'UNKNOWN' }] }).valid === false],
  ['private key material is rejected', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], publicKeyPem: '-----BEGIN PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----' }] }).valid === false],
  ['non-Ed25519 key is rejected', (() => {
    const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    return validate({ ...valid, reviewers: [{ ...valid.reviewers[0], publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) }] }).valid === false;
  })()],
  ['disabled reviewer does not count as active', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], enabled: false }] }).valid === false],
  ['revoked key requires complete revocation metadata', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], status: 'REVOKED', enabled: false }] }).valid === false],
  ['revoked key with metadata is retained but not active', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], status: 'REVOKED', enabled: false, revokedAt: '2026-12-27T08:00:00.000Z', revokedBy: 'security-admin-1', revocationReason: 'KEY_COMPROMISE' }] }).valid === false],
  ['unknown key status fails closed', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], status: 'UNKNOWN' }] }).valid === false],
  ['invalid key validity interval fails closed', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], validUntil: '2025-01-01T00:00:00.000Z' }] }).valid === false],
  ['future-valid ACTIVE key fails readiness', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], validFrom: '2028-01-01T00:00:00.000Z' }] }).errors.includes('ACTIVE_REVIEWER_KEY_OUTSIDE_VALIDITY_WINDOW:test-reviewer:test-key-1')],
  ['expired ACTIVE key fails readiness', validate({ ...valid, reviewers: [{ ...valid.reviewers[0], validUntil: '2026-12-31T23:59:59.999Z' }] }).errors.includes('ACTIVE_REVIEWER_KEY_OUTSIDE_VALIDITY_WINDOW:test-reviewer:test-key-1')],
  ['invalid validation clock fails closed', validateProductionReviewConfig({ ...valid, now: 'not-a-date' }).valid === false],
  ['duplicate source policies fail closed', validate({ ...valid, trustedSourcePolicies: [...valid.trustedSourcePolicies, valid.trustedSourcePolicies[0]] }).valid === false]
];

for (const [name, passed] of checks) {
  console.log((passed ? 'PASS: ' : 'FAIL: ') + name);
  assert.ok(passed, name);
}
console.log('Production review config guard tests passed: ' + checks.length);
