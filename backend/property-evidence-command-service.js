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

  // Atomic ABPAS profile import: the profile, source evidence and audit event
  // are committed together. This service does not perform network lookups.
  async function importAbpasProfile({ property, evidenceRecord, auditRecord }) {
    if (!property || typeof property.id !== 'string' || !property.id.trim() ||
        property.sourceKey !== 'MP_ABPAS_ARCGIS' ||
        typeof property.sourceRecordId !== 'string' || !/^\d+$/.test(property.sourceRecordId)) {
      throw new TypeError('A valid server-built ABPAS property identity is required.');
    }
    if (!evidenceRecord || evidenceRecord.propertyId !== property.id ||
        evidenceRecord.sourceKey !== 'MP_ABPAS_ARCGIS' ||
        typeof evidenceRecord.id !== 'string' || !evidenceRecord.id.trim() ||
        evidenceRecord.status !== 'NOT_CHECKED') {
      throw new TypeError('ABPAS source evidence must match the profile and remain NOT_CHECKED.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'ABPAS_PUBLIC_RECORD_IMPORTED' ||
        auditRecord.entityId !== property.id) {
      throw new TypeError('A matching ABPAS import audit record is required.');
    }

    return transactionRunner.run(['properties', 'evidence', 'audit'], snapshot => {
      const duplicate = snapshot.properties.find(row =>
        row && row.sourceKey === 'MP_ABPAS_ARCGIS' &&
        String(row.sourceRecordId) === property.sourceRecordId
      );
      if (duplicate) {
        const error = new Error('This ABPAS record is already imported.');
        error.status = 409;
        error.existingPropertyId = duplicate.id;
        throw error;
      }
      return {
        properties: [property, ...snapshot.properties],
        evidence: [...snapshot.evidence, evidenceRecord],
        audit: [...snapshot.audit, auditRecord].slice(-500)
      };
    });
  }

  // Source-key ingestion persists the source registry identity and evidence audit
  // event in one commit, without allowing clients to choose the source display name.
  async function ingestSourceEvidence({ propertyId, evidenceRecord, auditRecord }) {
    if (typeof propertyId !== 'string' || !propertyId.trim()) {
      throw new TypeError('A property ID is required.');
    }
    if (!evidenceRecord || evidenceRecord.propertyId !== propertyId ||
        typeof evidenceRecord.id !== 'string' || !evidenceRecord.id.trim() ||
        typeof evidenceRecord.sourceKey !== 'string' || !evidenceRecord.sourceKey.trim() ||
        typeof evidenceRecord.status !== 'string') {
      throw new TypeError('Source evidence must match the property and cannot self-assert VERIFIED.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'EVIDENCE_INGESTED' || auditRecord.entityId !== evidenceRecord.id) {
      throw new TypeError('A matching EVIDENCE_INGESTED audit record is required.');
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

  return Object.freeze({ appendEvidence, importAbpasProfile, ingestSourceEvidence });
}

module.exports = { createPropertyEvidenceCommandService };
