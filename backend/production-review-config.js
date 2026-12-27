'use strict';

const { validateProductionReviewConfig } = require('./production-review-config-guard');

const ENV_KEYS = Object.freeze({
  sourceRegistry: 'NARMADA_X_TRUSTED_SOURCE_REGISTRY_JSON',
  trustedSourcePolicies: 'NARMADA_X_TRUSTED_SOURCE_POLICIES_JSON',
  reviewers: 'NARMADA_X_REVIEWERS_JSON',
  policyVersion: 'NARMADA_X_REVIEW_POLICY_VERSION'
});

function containsPrivateMaterial(value) {
  if (Array.isArray(value)) return value.some(containsPrivateMaterial);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, item]) =>
    /private.?key|secret/i.test(key) ||
    (typeof item === 'string' && /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(item)) ||
    containsPrivateMaterial(item)
  );
}

function parseJsonArray(raw, envKey, errors) {
  if (typeof raw !== 'string' || !raw.trim()) {
    errors.push('CONFIG_ENV_REQUIRED:' + envKey);
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      errors.push('CONFIG_ENV_MUST_BE_JSON_ARRAY:' + envKey);
      return [];
    }
    return parsed;
  } catch (_) {
    errors.push('CONFIG_ENV_INVALID_JSON:' + envKey);
    return [];
  }
}

/**
 * Loads only explicitly supplied production review configuration.
 * No defaults, secrets, key generation, network access, or server activation.
 * Invalid or incomplete configuration always returns configured=false and config=null.
 */
function loadProductionReviewConfig(env = process.env) {
  const errors = [];
  const sourceRegistry = parseJsonArray(env[ENV_KEYS.sourceRegistry], ENV_KEYS.sourceRegistry, errors);
  const trustedSourcePolicies = parseJsonArray(env[ENV_KEYS.trustedSourcePolicies], ENV_KEYS.trustedSourcePolicies, errors);
  const reviewers = parseJsonArray(env[ENV_KEYS.reviewers], ENV_KEYS.reviewers, errors);
  const policyVersion = typeof env[ENV_KEYS.policyVersion] === 'string'
    ? env[ENV_KEYS.policyVersion].trim()
    : '';

  if (!policyVersion) errors.push('CONFIG_ENV_REQUIRED:' + ENV_KEYS.policyVersion);
  if (containsPrivateMaterial(reviewers)) errors.push('PRIVATE_KEY_OR_SECRET_MATERIAL_FORBIDDEN_IN_REVIEWER_CONFIG');

  if (errors.length) {
    return {
      configured: false,
      config: null,
      validation: { valid: false, errors, warnings: [] }
    };
  }

  const config = { sourceRegistry, trustedSourcePolicies, reviewers, policyVersion };
  const validation = validateProductionReviewConfig(config);
  return {
    configured: validation.valid === true,
    config: validation.valid === true ? config : null,
    validation
  };
}

module.exports = { ENV_KEYS, loadProductionReviewConfig };
