'use strict';

const crypto = require('crypto');

/**
 * Validate production review configuration without loading secrets or creating keys.
 * This is a fail-closed guard only; it does not activate the pipeline or integrate server.js.
 */
function validateProductionReviewConfig({
  sourceRegistry = [],
  trustedSourcePolicies = [],
  reviewers = [],
  policyVersion,
  now = new Date()
} = {}) {
  const errors = [];
  const warnings = [];
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(nowMs)) errors.push('VALIDATION_TIME_INVALID');

  if (!Array.isArray(sourceRegistry)) errors.push('SOURCE_REGISTRY_MUST_BE_ARRAY');
  if (!Array.isArray(trustedSourcePolicies)) errors.push('SOURCE_POLICIES_MUST_BE_ARRAY');
  if (!Array.isArray(reviewers)) errors.push('REVIEWERS_MUST_BE_ARRAY');
  if (typeof policyVersion !== 'string' || !policyVersion.trim()) {
    errors.push('POLICY_VERSION_REQUIRED');
  }

  if (errors.length) return { valid: false, errors, warnings };

  const sources = new Map();
  for (const source of sourceRegistry) {
    if (!source || typeof source.key !== 'string' || !source.key.trim()) {
      errors.push('SOURCE_KEY_REQUIRED');
      continue;
    }
    if (sources.has(source.key)) errors.push('DUPLICATE_SOURCE_KEY:' + source.key);
    sources.set(source.key, source);
  }

  const policies = new Map();
  for (const policy of trustedSourcePolicies) {
    if (!policy || typeof policy.sourceKey !== 'string' || !policy.sourceKey.trim()) {
      errors.push('POLICY_SOURCE_KEY_REQUIRED');
      continue;
    }
    if (policies.has(policy.sourceKey)) {
      errors.push('DUPLICATE_SOURCE_POLICY:' + policy.sourceKey);
      continue;
    }
    policies.set(policy.sourceKey, policy);

    const source = sources.get(policy.sourceKey);
    if (!source) {
      errors.push('POLICY_SOURCE_NOT_REGISTERED:' + policy.sourceKey);
      continue;
    }
    if (policy.enabled !== true) {
      errors.push('SOURCE_POLICY_NOT_EXPLICITLY_ENABLED:' + policy.sourceKey);
      continue;
    }

    let registeredOrigin;
    let sourceOrigin;
    try {
      registeredOrigin = new URL(source.baseUrl).origin;
      sourceOrigin = new URL(policy.sourceUrl || source.baseUrl).origin;
      if (new URL(source.baseUrl).protocol !== 'https:' ||
          new URL(policy.sourceUrl || source.baseUrl).protocol !== 'https:') {
        errors.push('SOURCE_URL_MUST_USE_HTTPS:' + policy.sourceKey);
      }
    } catch (_) {
      errors.push('SOURCE_URL_INVALID:' + policy.sourceKey);
      continue;
    }

    if (!Array.isArray(policy.allowedOrigins) ||
        !policy.allowedOrigins.includes(registeredOrigin) ||
        !policy.allowedOrigins.includes(sourceOrigin) ||
        registeredOrigin !== sourceOrigin) {
      errors.push('SOURCE_ORIGIN_NOT_EXPLICITLY_ALLOWLISTED:' + policy.sourceKey);
    }
  }

  if (policies.size === 0) errors.push('NO_TRUSTED_SOURCE_POLICIES_CONFIGURED');

  const reviewerKeys = new Set();
  let activeReviewers = 0;
  for (const reviewer of reviewers) {
    if (!reviewer || typeof reviewer.reviewerId !== 'string' ||
        !reviewer.reviewerId.trim() || typeof reviewer.keyId !== 'string' ||
        !reviewer.keyId.trim()) {
      errors.push('REVIEWER_ID_AND_KEY_ID_REQUIRED');
      continue;
    }
    const identity = reviewer.reviewerId + ':' + reviewer.keyId;
    if (reviewerKeys.has(identity)) errors.push('DUPLICATE_REVIEWER_KEY:' + identity);
    reviewerKeys.add(identity);

    const validIso = value => typeof value === 'string' &&
      Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString() === value;
    if (!['ACTIVE', 'REVOKED', 'RETIRED'].includes(reviewer.status)) {
      errors.push('REVIEWER_KEY_STATUS_INVALID:' + identity);
      continue;
    }
    if (!validIso(reviewer.validFrom) || !validIso(reviewer.validUntil) ||
        Date.parse(reviewer.validFrom) >= Date.parse(reviewer.validUntil)) {
      errors.push('REVIEWER_KEY_VALIDITY_WINDOW_INVALID:' + identity);
      continue;
    }
    if (reviewer.status === 'ACTIVE') {
      if (nowMs < Date.parse(reviewer.validFrom) || nowMs > Date.parse(reviewer.validUntil)) {
        errors.push('ACTIVE_REVIEWER_KEY_OUTSIDE_VALIDITY_WINDOW:' + identity);
        continue;
      }
      if (reviewer.enabled !== true || reviewer.revokedAt || reviewer.revokedBy || reviewer.revocationReason) {
        errors.push('ACTIVE_REVIEWER_KEY_STATE_INVALID:' + identity);
        continue;
      }
      activeReviewers++;
    } else if (reviewer.enabled === true) {
      errors.push('INACTIVE_REVIEWER_KEY_MUST_BE_DISABLED:' + identity);
      continue;
    } else if (reviewer.status === 'REVOKED') {
      if (!validIso(reviewer.revokedAt) || !String(reviewer.revokedBy || '').trim() ||
          !String(reviewer.revocationReason || '').trim() ||
          Date.parse(reviewer.revokedAt) < Date.parse(reviewer.validFrom)) {
        errors.push('REVIEWER_KEY_REVOCATION_METADATA_REQUIRED:' + identity);
        continue;
      }
    } else if (!validIso(reviewer.retiredAt) || !String(reviewer.retiredBy || '').trim() ||
        !String(reviewer.retirementReason || '').trim()) {
      errors.push('REVIEWER_KEY_RETIREMENT_METADATA_REQUIRED:' + identity);
      continue;
    }

    if (typeof reviewer.publicKeyPem !== 'string' ||
        !reviewer.publicKeyPem.includes('-----BEGIN PUBLIC KEY-----') ||
        reviewer.publicKeyPem.includes('PRIVATE KEY-----')) {
      errors.push('ACTIVE_REVIEWER_PUBLIC_KEY_REQUIRED:' + identity);
      continue;
    }
    try {
      const key = crypto.createPublicKey(reviewer.publicKeyPem);
      if (key.asymmetricKeyType !== 'ed25519') {
        errors.push('REVIEWER_KEY_MUST_BE_ED25519:' + identity);
      }
    } catch (_) {
      errors.push('REVIEWER_PUBLIC_KEY_INVALID:' + identity);
    }
  }

  if (activeReviewers === 0) errors.push('NO_ACTIVE_REVIEWER_KEYS_CONFIGURED');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    policyVersion: typeof policyVersion === 'string' ? policyVersion.trim() : null,
    configuredSourcePolicyCount: policies.size,
    activeReviewerKeyCount: activeReviewers
  };
}

module.exports = { validateProductionReviewConfig };
