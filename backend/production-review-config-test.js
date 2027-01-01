'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { ENV_KEYS, loadProductionReviewConfig } = require('./production-review-config');

function fixtureEnv() {
  const { publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    [ENV_KEYS.sourceRegistry]: JSON.stringify([{
      key: 'TEST_SOURCE',
      authority: 'Synthetic Authority',
      baseUrl: 'https://records.example.gov'
    }]),
    [ENV_KEYS.trustedSourcePolicies]: JSON.stringify([{
      sourceKey: 'TEST_SOURCE',
      enabled: true,
      allowedOrigins: ['https://records.example.gov']
    }]),
    [ENV_KEYS.reviewers]: JSON.stringify([{
      reviewerId: 'test-reviewer',
      keyId: 'test-key-1',
      enabled: true,
      status: 'ACTIVE',
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2028-01-01T00:00:00.000Z',
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' })
    }]),
    [ENV_KEYS.policyVersion]: 'test-policy-v1'
  };
}

const validEnv = fixtureEnv();
const valid = loadProductionReviewConfig(validEnv);
const checks = [
  ['valid synthetic environment loads validated config', valid.configured === true && valid.config !== null],
  ['empty environment fails closed without defaults', (() => {
    const result = loadProductionReviewConfig({});
    return result.configured === false && result.config === null && result.validation.errors.length >= 4;
  })()],
  ['malformed JSON fails closed', (() => {
    const result = loadProductionReviewConfig({ ...validEnv, [ENV_KEYS.reviewers]: '{bad json' });
    return result.configured === false && result.config === null &&
      result.validation.errors.includes('CONFIG_ENV_INVALID_JSON:' + ENV_KEYS.reviewers);
  })()],
  ['non-array JSON fails closed', (() => {
    const result = loadProductionReviewConfig({ ...validEnv, [ENV_KEYS.sourceRegistry]: '{}' });
    return result.configured === false && result.config === null &&
      result.validation.errors.includes('CONFIG_ENV_MUST_BE_JSON_ARRAY:' + ENV_KEYS.sourceRegistry);
  })()],
  ['missing policy version fails closed', (() => {
    const result = loadProductionReviewConfig({ ...validEnv, [ENV_KEYS.policyVersion]: '' });
    return result.configured === false && result.config === null;
  })()],
  ['private key property is rejected', (() => {
    const reviewers = JSON.parse(validEnv[ENV_KEYS.reviewers]);
    reviewers[0].privateKeyPem = 'must-not-be-present';
    const result = loadProductionReviewConfig({ ...validEnv, [ENV_KEYS.reviewers]: JSON.stringify(reviewers) });
    return result.configured === false && result.config === null &&
      result.validation.errors.includes('PRIVATE_KEY_OR_SECRET_MATERIAL_FORBIDDEN_IN_REVIEWER_CONFIG');
  })()],
  ['invalid source policy fails closed', (() => {
    const policies = JSON.parse(validEnv[ENV_KEYS.trustedSourcePolicies]);
    policies[0].enabled = false;
    const result = loadProductionReviewConfig({ ...validEnv, [ENV_KEYS.trustedSourcePolicies]: JSON.stringify(policies) });
    return result.configured === false && result.config === null;
  })()],
  ['valid result exposes no private signing key', valid.configured === true &&
    valid.config.reviewers.every(reviewer => !Object.keys(reviewer).some(key => /private.?key|secret/i.test(key)))]
];

for (const [name, passed] of checks) {
  console.log((passed ? 'PASS: ' : 'FAIL: ') + name);
  assert.ok(passed, name);
}
console.log('Production review config loader tests passed: ' + checks.length);
