'use strict';

function createPropertyEvidenceCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function appendEvidence({ propertyId, evidenceRecord, auditRecord }) {
    if (typeof propertyId !== 'string' || !propertyId.trim()) {
      throw new TypeError('A property ID is required.');
    }
    if (!evidenceRecord || evidenceRecord.propertyId !== propertyId ||
        typeof evidenceRecord.id !== 'string' || !evidenceRecord.id.trim()) {
      throw new TypeError('Evidence record must have an ID and match the property.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'EVIDENCE_ADDED' || auditRecord.entityId !== evidenceRecord.id) {
      throw new TypeError('A matching EVIDENCE_ADDED audit record is required.');
    }

    return transactionRunner.run(['properties', 'evidence', 'audit'], snapshot => {
      const propertyExists = snapshot.properties.some(property =>
        property && (property.id === propertyId || property.propertyId === propertyId)
      );
      if (!propertyExists) {
        const error = new Error('Property not found.');
        error.status = 404;
        throw error;
      }
      return {
        evidence: [...snapshot.evidence, evidenceRecord],
        audit: [...snapshot.audit, auditRecord].slice(-500)
      };
    });
  }

  return Object.freeze({ appendEvidence });
}

module.exports = { createPropertyEvidenceCommandService };
