'use strict';

const express = require('express');
const { validateProductionReviewConfig } = require('./production-review-config-guard');
const { createSupabaseBackedVillageIdentityResolver } = require('./supabase-backed-village-identity');

const PRINCIPLE = 'NO EVIDENCE ≠ NEGATIVE EVIDENCE';

function parseArray(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try { const value = JSON.parse(raw); return Array.isArray(value) ? value : []; }
  catch (_) { return []; }
}

function cleanInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const allowed = ['villageName', 'village', 'districtLgdCode', 'tehsilLgdCode'];
  const result = {};
  for (const key of allowed) {
    if (input[key] !== undefined && input[key] !== null) result[key] = String(input[key]).trim().slice(0, 160);
  }
  return result;
}

function publicMapping(mapping) {
  if (!mapping) return null;
  return {
    districtLgdCode: mapping.districtLgdCode,
    tehsilLgdCode: mapping.tehsilLgdCode,
    villageLgdCode: mapping.villageLgdCode,
    officialName: mapping.officialName
  };
}

function createNarmadaXReviewRouter({ env = process.env, keyStore, appendAudit } = {}) {
  if (!keyStore || typeof keyStore.listReviewerKeys !== 'function') throw new TypeError('A durable reviewer key store is required.');
  const router = express.Router();
  const sourceRegistry = parseArray(env.NARMADA_X_TRUSTED_SOURCE_REGISTRY_JSON);
  const trustedSourcePolicies = parseArray(env.NARMADA_X_TRUSTED_SOURCE_POLICIES_JSON);
  const policyVersion = typeof env.NARMADA_X_REVIEW_POLICY_VERSION === 'string' ? env.NARMADA_X_REVIEW_POLICY_VERSION.trim() : '';
  const resolver = createSupabaseBackedVillageIdentityResolver({
    sourceRegistry, trustedSourcePolicies, policyVersion, keyStore
  });

  router.get('/status', async (req, res) => {
    try {
      const reviewers = await keyStore.listReviewerKeys();
      const validation = validateProductionReviewConfig({ sourceRegistry, trustedSourcePolicies, reviewers, policyVersion });
      return res.json({
        module: 'NARMADA_X_VILLAGE_IDENTITY_REVIEW',
        reviewPipelineConfigured: validation.valid === true,
        validationErrors: validation.errors,
        policyVersion: validation.valid ? validation.policyVersion : null,
        reviewerKeyCount: reviewers.length,
        principle: PRINCIPLE
      });
    } catch (_) {
      return res.status(503).json({
        module: 'NARMADA_X_VILLAGE_IDENTITY_REVIEW',
        reviewPipelineConfigured: false,
        validationErrors: ['DURABLE_REVIEWER_REGISTRY_UNAVAILABLE'],
        policyVersion: null,
        principle: PRINCIPLE
      });
    }
  });

  router.post('/village-identity/resolve', async (req, res) => {
    if (typeof appendAudit !== 'function') {
      return res.status(503).json({ error: 'Durable audit storage is unavailable; review is disabled.' });
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const input = cleanInput(body.input);
    if (!input) return res.status(400).json({ error: 'Input must be an object.' });
    const mappings = body.mappings;
    if (!input.villageName && !input.village) return res.status(400).json({ error: 'A villageName is required.' });
    if (!Array.isArray(mappings) || mappings.length === 0 || mappings.length > 500) {
      return res.status(400).json({ error: 'Provide between 1 and 500 registry mappings.' });
    }
    if (mappings.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
      return res.status(400).json({ error: 'Every registry mapping must be an object.' });
    }

    let result;
    try {
      result = await resolver(input, mappings);
    } catch (_) {
      result = { status: 'CANDIDATE', matchCount: 0, reason: 'DURABLE_REVIEWER_REGISTRY_UNAVAILABLE', mapping: null };
    }
    const mapping = publicMapping(result.mapping);
    const attestation = result.status === 'VERIFIED' ? result.mapping?.evidence?.reviewAttestation : null;
    const reviewer = attestation ? {
      reviewerId: String(attestation.reviewerId || '').slice(0, 120),
      keyId: String(attestation.keyId || '').slice(0, 120),
      algorithm: 'Ed25519',
      reviewedAt: attestation.reviewedAt,
      evidenceFingerprint: result.mapping?.evidence?.recordFingerprint || null
    } : null;
    const auditEntityId = mapping?.villageLgdCode || 'UNRESOLVED_VILLAGE_IDENTITY';

    try {
      await appendAudit('NARMADA_X_VILLAGE_IDENTITY_RESOLUTION', auditEntityId, {
        status: result.status,
        reason: result.reason || null,
        matchCount: result.matchCount,
        districtLgdCode: mapping?.districtLgdCode || null,
        tehsilLgdCode: mapping?.tehsilLgdCode || null,
        villageLgdCode: mapping?.villageLgdCode || null,
        policyVersion: policyVersion || null,
        reviewer
      });
    } catch (_) {
      return res.status(503).json({ error: 'Audit write failed; no verification result can be issued.', status: 'NOT_ISSUED' });
    }

    return res.json({
      status: result.status,
      matchCount: result.matchCount,
      reason: result.reason || null,
      mapping,
      reviewer,
      reviewPipelineConfigured: !['DURABLE_REVIEWER_CONFIGURATION_INVALID', 'DURABLE_REVIEWER_REGISTRY_UNAVAILABLE'].includes(result.reason),
      principle: PRINCIPLE
    });
  });

  return router;
}

module.exports = { createNarmadaXReviewRouter, parseArray };
