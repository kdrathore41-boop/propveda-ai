'use strict';

const express = require('express');
const { resolveVillageIdentity } = require('./village-identity-registry');
const { createConfiguredOfficialEvidenceReviewPipeline } = require('./configured-official-evidence-review-pipeline');

const PRINCIPLE = 'NO EVIDENCE ≠ NEGATIVE EVIDENCE';

function cleanInput(input = {}) {
  const allowed = ['villageName', 'village', 'districtLgdCode', 'tehsilLgdCode'];
  const result = {};
  for (const key of allowed) {
    if (input[key] !== undefined && input[key] !== null) {
      result[key] = String(input[key]).trim().slice(0, 160);
    }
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

function createNarmadaXReviewRouter({ env = process.env, appendAudit } = {}) {
  const router = express.Router();
  const configured = createConfiguredOfficialEvidenceReviewPipeline(env);

  router.get('/status', (req, res) => {
    res.json({
      module: 'NARMADA_X_VILLAGE_IDENTITY_REVIEW',
      reviewPipelineConfigured: configured.configured === true,
      validationErrors: configured.validation?.errors || [],
      policyVersion: configured.configured ? configured.validation.policyVersion : null,
      principle: PRINCIPLE
    });
  });

  router.post('/village-identity/resolve', async (req, res) => {
    if (typeof appendAudit !== 'function') {
      return res.status(503).json({ error: 'Audit storage is unavailable; review is disabled.' });
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const input = cleanInput(body.input);
    const mappings = body.mappings;

    if (!input.villageName && !input.village) {
      return res.status(400).json({ error: 'A villageName is required.' });
    }
    if (!Array.isArray(mappings) || mappings.length === 0 || mappings.length > 500) {
      return res.status(400).json({ error: 'Provide between 1 and 500 registry mappings.' });
    }
    if (mappings.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
      return res.status(400).json({ error: 'Every registry mapping must be an object.' });
    }

    const isTrustedOfficialEvidence = configured.configured && configured.pipeline
      ? configured.pipeline.isTrustedOfficialEvidence
      : undefined;

    const result = resolveVillageIdentity(input, mappings, { isTrustedOfficialEvidence });
    const mapping = publicMapping(result.mapping);
    const auditEntityId = mapping?.villageLgdCode || 'UNRESOLVED_VILLAGE_IDENTITY';

    try {
      await appendAudit('NARMADA_X_VILLAGE_IDENTITY_RESOLUTION', auditEntityId, {
        status: result.status,
        reason: result.reason,
        matchCount: result.matchCount,
        districtLgdCode: mapping?.districtLgdCode || null,
        tehsilLgdCode: mapping?.tehsilLgdCode || null,
        villageLgdCode: mapping?.villageLgdCode || null,
        policyVersion: configured.configured ? configured.validation.policyVersion : null,
        reviewer: result.status === 'VERIFIED' && result.mapping?.evidence?.reviewAttestation
          ? {
              reviewerId: String(result.mapping.evidence.reviewAttestation.reviewerId).slice(0, 120),
              keyId: String(result.mapping.evidence.reviewAttestation.keyId).slice(0, 120),
              algorithm: 'Ed25519',
              reviewedAt: result.mapping.evidence.reviewAttestation.reviewedAt,
              evidenceFingerprint: result.mapping.evidence.recordFingerprint || null
            }
          : null
      });
    } catch (_) {
      return res.status(503).json({
        error: 'Audit write failed; no verification result can be issued.',
        status: 'NOT_ISSUED'
      });
    }

    return res.json({
      status: result.status,
      matchCount: result.matchCount,
      reason: result.reason,
      mapping,
      reviewPipelineConfigured: configured.configured === true,
      principle: PRINCIPLE
    });
  });

  return router;
}

module.exports = { createNarmadaXReviewRouter };
