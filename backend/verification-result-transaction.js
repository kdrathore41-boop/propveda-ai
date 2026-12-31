'use strict';

const { RESULTS } = require('./verification-workflow');
const { isUnattestedVerifiedWrite } = require('./verification-authorization');

function createVerificationResultTransaction({ transactionRunner, applyResult, applyEvidenceResult, createAuditId, now = () => new Date().toISOString() }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function' ||
      typeof applyResult !== 'function' || typeof applyEvidenceResult !== 'function' ||
      typeof createAuditId !== 'function') {
    throw new TypeError('Transaction runner and verification mutation functions are required.');
  }

  async function record({ propertyId, caseId, result, notes = '', confidenceImpact = 'UNCHANGED', actor = 'USER' }) {
    if (typeof propertyId !== 'string' || !propertyId.trim() ||
        typeof caseId !== 'string' || !caseId.trim()) {
      throw new TypeError('Property ID and verification case ID are required.');
    }
    if (!RESULTS.includes(result)) {
      const error = new Error('Invalid verification result.');
      error.status = 400;
      throw error;
    }
    if (isUnattestedVerifiedWrite(result)) {
      const error = new Error('VERIFIED requires a cryptographically authenticated reviewer decision.');
      error.status = 403;
      error.code = 'REVIEWER_ATTESTATION_REQUIRED';
      throw error;
    }
    let evidenceUpdateResult = null;
    return transactionRunner.run(['verification_cases', 'evidence', 'audit'], snapshot => {
      const cloneRows = rows => JSON.parse(JSON.stringify(rows));
      const cases = cloneRows(snapshot.verification_cases);
      const evidence = cloneRows(snapshot.evidence);
      const audit = cloneRows(snapshot.audit);
      const row = cases.find(item => item && item.propertyId === propertyId && item.caseId === caseId);
      if (!row) {
        const error = new Error('Verification case not found.');
        error.status = 404;
        throw error;
      }

      applyResult(row, result, notes, confidenceImpact, actor);
      const evidenceUpdate = applyEvidenceResult(evidence, row, result, actor);
      evidenceUpdateResult = evidenceUpdate;
      const auditDetails = {
        caseId: row.caseId,
        result,
        confidenceImpact: row.confidenceImpact,
        evidenceIds: evidenceUpdate.evidenceIds,
        evidenceUpdated: evidenceUpdate.updatedCount,
        reassessmentRequired: true
      };
      audit.push({
        id: createAuditId(),
        action: 'VERIFICATION_RESULT_RECORDED',
        entityId: propertyId,
        details: auditDetails,
        createdAt: now()
      });

      return {
        verification_cases: cases,
        evidence,
        audit: audit.slice(-500)
      };
    }).then(committed => {
      const cases = committed.records.verification_cases;
      const updated = cases.find(item => item && item.propertyId === propertyId && item.caseId === caseId);
      return { ...updated, evidenceUpdate: evidenceUpdateResult };
    });
  }

  return Object.freeze({ record });
}

module.exports = { createVerificationResultTransaction };
