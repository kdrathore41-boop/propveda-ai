'use strict';

const { validateProductionReviewConfig } = require('./production-review-config-guard');
const { createOfficialEvidenceReviewPipeline } = require('./official-evidence-review-pipeline');
const { resolveVillageIdentity } = require('./village-identity-registry');

/**
 * Rebuild the reviewer verifier from the durable registry for every resolution.
 * A revoked/expired key therefore cannot remain trusted through a stale in-memory cache.
 */
function createSupabaseBackedVillageIdentityResolver({
  sourceRegistry = [],
  trustedSourcePolicies = [],
  policyVersion,
  keyStore
} = {}) {
  if (!keyStore || typeof keyStore.listReviewerKeys !== 'function') {
    throw new TypeError('A durable reviewer key store is required.');
  }

  return async function resolveWithDurableReviewerKeys(input = {}, mappings = []) {
    try {
      const reviewers = await keyStore.listReviewerKeys();
      const validation = validateProductionReviewConfig({
        sourceRegistry,
        trustedSourcePolicies,
        reviewers,
        policyVersion
      });
      if (!validation.valid) {
        return {
          status: 'CANDIDATE',
          matchCount: 0,
          reason: 'DURABLE_REVIEWER_CONFIGURATION_INVALID',
          mapping: null,
          validationErrors: validation.errors
        };
      }

      const pipeline = createOfficialEvidenceReviewPipeline({
        sourceRegistry,
        trustedSourcePolicies,
        reviewers,
        policyVersion
      });
      return resolveVillageIdentity(input, mappings, {
        isTrustedOfficialEvidence: pipeline.isTrustedOfficialEvidence
      });
    } catch (_) {
      return {
        status: 'CANDIDATE',
        matchCount: 0,
        reason: 'DURABLE_REVIEWER_REGISTRY_UNAVAILABLE',
        mapping: null
      };
    }
  };
}

module.exports = { createSupabaseBackedVillageIdentityResolver };
