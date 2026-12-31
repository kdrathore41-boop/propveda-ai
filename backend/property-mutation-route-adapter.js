'use strict';

const { mapPropertyCommandError } = require('./property-command-http-contract');

function normalizePropertyPatch(body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const aliases = { type: 'propertyType', askingPrice: 'price', area: 'size' };
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    const normalized = aliases[key] || key;
    if (Object.prototype.hasOwnProperty.call(output, normalized) &&
        key !== normalized) continue; // Canonical field wins, matching the existing route.
    output[normalized] = value;
  }
  return output;
}

// These handlers must be mounted behind the existing API authorization guard.
// This adapter deliberately does not make authorization decisions itself.
function createPropertyMutationHandlers({
  propertyRecordService,
  propertyCommandService,
  propertyEvidenceCommandService,
  buildProperty,
  createAuditRecord,
  publicPropertyView,
  buildEvidence,
  isUnattestedVerifiedWrite
}) {
  if (!propertyRecordService || typeof propertyRecordService.createProperty !== 'function' ||
      typeof propertyRecordService.updateProperty !== 'function' ||
      !propertyCommandService || typeof propertyCommandService.changeInventoryStatus !== 'function' ||
      !propertyEvidenceCommandService || typeof propertyEvidenceCommandService.appendEvidence !== 'function' ||
      typeof buildProperty !== 'function' || typeof createAuditRecord !== 'function' ||
      typeof publicPropertyView !== 'function' ||
      typeof buildEvidence !== 'function' ||
      typeof isUnattestedVerifiedWrite !== 'function') {
    throw new TypeError('All property mutation services and route dependencies are required.');
  }

  async function respond(res, operation) {
    try {
      const result = await operation();
      return result;
    } catch (error) {
      const mapped = mapPropertyCommandError(error);
      return res.status(mapped.statusCode).json(mapped.body);
    }
  }

  return Object.freeze({
    create: (req, res) => respond(res, async () => {
      const property = buildProperty(req.body || {});
      const auditRecord = createAuditRecord('PROPERTY_CREATED', property.id, {
        propertyId: property.propertyId || property.id
      });
      await propertyRecordService.createProperty({ property, auditRecord });
      return res.status(201).json(property);
    }),

    update: (req, res) => respond(res, async () => {
      const body = req.body || {};
      const changes = normalizePropertyPatch(body);
      const auditRecord = createAuditRecord('PROPERTY_UPDATED', req.params.id, {
        changedFields: Object.keys(body)
      });
      const result = await propertyRecordService.updateProperty({
        propertyId: req.params.id, changes, auditRecord
      });
      const updated = result.records.properties.find(row =>
        row.id === req.params.id || row.propertyId === req.params.id
      );
      if (!updated) throw new Error('Committed property update was not returned.');
      return res.json({
        property: publicPropertyView(updated),
        updatedAt: updated.updatedAt
      });
    }),

    changeInventoryStatus: (req, res) => respond(res, async () => {
      const status = String(req.body && req.body.status || '').trim().toUpperCase();
      const auditRecord = createAuditRecord('PROPERTY_INVENTORY_STATUS_CHANGED', req.params.id, {});
      const result = await propertyCommandService.changeInventoryStatus({
        propertyId: req.params.id, status, auditRecord
      });
      const updated = result.records.properties.find(row =>
        row.id === req.params.id || row.propertyId === req.params.id
      );
      if (!updated) throw new Error('Committed inventory update was not returned.');
      return res.json({
        propertyId: updated.propertyId || updated.id,
        inventoryStatus: updated.inventoryStatus
      });
    }),

    appendEvidence: (req, res) => respond(res, async () => {
      const body = req.body || {};
      if (isUnattestedVerifiedWrite(body.status)) {
        return res.status(403).json({
          error: 'VERIFIED requires a cryptographically authenticated reviewer decision.',
          code: 'REVIEWER_ATTESTATION_REQUIRED'
        });
      }
      // The builder must mirror the legacy /evidence request validation and generate
      // the evidence ID server-side; never accept a client-authored evidenceRecord.
      const evidenceRecord = buildEvidence(req.params.id, body);
      const auditRecord = createAuditRecord('EVIDENCE_ADDED', evidenceRecord && evidenceRecord.id, {});
      await propertyEvidenceCommandService.appendEvidence({
        propertyId: req.params.id, evidenceRecord, auditRecord
      });
      return res.status(201).json(evidenceRecord);
    })
  });
}

module.exports = { createPropertyMutationHandlers, normalizePropertyPatch };
