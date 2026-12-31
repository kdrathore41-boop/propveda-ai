'use strict';

function createSourceEvidenceIngestHandler({
  getSource,
  propertyEvidenceCommandService,
  createId,
  createAuditRecord,
  isUnattestedVerifiedWrite,
  validStatuses = ['VERIFIED', 'PARTIALLY_VERIFIED', 'UNRESOLVED', 'CONFLICTING', 'NOT_CHECKED'],
  validConfidences = ['HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'],
  now = () => new Date().toISOString()
}) {
  if (typeof getSource !== 'function' || !propertyEvidenceCommandService ||
      typeof propertyEvidenceCommandService.ingestSourceEvidence !== 'function' ||
      typeof createId !== 'function' || typeof createAuditRecord !== 'function' ||
      typeof isUnattestedVerifiedWrite !== 'function') {
    throw new TypeError('Source evidence ingest dependencies are required.');
  }

  return async function ingestSourceEvidence(req, res) {
    try {
      const propertyId = req.params.id;
      const body = req.body || {};
      if (isUnattestedVerifiedWrite(body.status)) {
        return res.status(403).json({
          error: 'VERIFIED requires a cryptographically authenticated reviewer decision.',
          code: 'REVIEWER_ATTESTATION_REQUIRED'
        });
      }
      const sourceKey = String(body.sourceKey || '').trim().toUpperCase();
      const source = sourceKey ? getSource(sourceKey) : null;
      if (!source) return res.status(400).json({ error: 'Unknown sourceKey' });
      if (!body.dimension || !body.observation) {
        return res.status(400).json({ error: 'dimension and observation are required' });
      }

      const timestamp = now();
      const evidenceRecord = {
        id: createId('ev'),
        propertyId,
        dimension: String(body.dimension).toUpperCase(),
        observation: String(body.observation),
        source: source.name,
        sourceKey: source.key,
        reference: body.reference || '',
        observedAt: body.observedAt || timestamp,
        status: validStatuses.includes(body.status) ? body.status : 'NOT_CHECKED',
        confidence: validConfidences.includes(body.confidence) ? body.confidence : 'UNKNOWN',
        verificationMethod: body.verificationMethod || source.accessMethod,
        rawEvidenceRef: body.rawEvidenceRef || '',
        notes: body.notes || '',
        createdAt: timestamp
      };
      const auditRecord = createAuditRecord('EVIDENCE_INGESTED', evidenceRecord.id, {
        propertyId, sourceKey: source.key, dimension: evidenceRecord.dimension
      });
      await propertyEvidenceCommandService.ingestSourceEvidence({
        propertyId, evidenceRecord, auditRecord
      });
      return res.status(201).json(evidenceRecord);
    } catch (error) {
      if (error && error.status === 404) return res.status(404).json({ error: 'Property not found' });
      return res.status(500).json({ error: 'Source evidence could not be ingested' });
    }
  };
}

module.exports = { createSourceEvidenceIngestHandler };
