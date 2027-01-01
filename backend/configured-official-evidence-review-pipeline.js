'use strict';

const { loadProductionReviewConfig } = require('./production-review-config');
const { createOfficialEvidenceReviewPipeline } = require('./official-evidence-review-pipeline');

/**
 * Build the cryptographic evidence pipeline only from explicitly validated config.
 * This factory does not activate routes, fetch government data, or create signing keys.
 */
function createConfiguredOfficialEvidenceReviewPipeline(env = process.env) {
  const loaded = loadProductionReviewConfig(env);
  if (loaded.configured !== true || !loaded.config) {
    return {
      configured: false,
      pipeline: null,
      validation: loaded.validation
    };
  }

  return {
    configured: true,
    pipeline: createOfficialEvidenceReviewPipeline(loaded.config),
    validation: loaded.validation
  };
}

module.exports = { createConfiguredOfficialEvidenceReviewPipeline };
