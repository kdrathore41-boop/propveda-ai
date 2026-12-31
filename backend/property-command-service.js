'use strict';

const INVENTORY_STATUSES = new Set(['ACTIVE', 'INACTIVE']);

function createPropertyCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function changeInventoryStatus({ propertyId, status, auditRecord }) {
    if (typeof propertyId !== 'string' || !propertyId.trim()) {
      throw new TypeError('A property ID is required.');
    }
    const normalizedStatus = String(status || '').trim().toUpperCase();
    if (!INVENTORY_STATUSES.has(normalizedStatus)) {
      throw new TypeError('Inventory status must be ACTIVE or INACTIVE.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'PROPERTY_INVENTORY_STATUS_CHANGED') {
      throw new TypeError('A property inventory status audit record is required.');
    }

    return transactionRunner.run(['properties', 'audit'], snapshot => {
      const index = snapshot.properties.findIndex(property =>
        property && (property.id === propertyId || property.propertyId === propertyId)
      );
      if (index < 0) {
        const error = new Error('Property not found.');
        error.status = 404;
        throw error;
      }
      const current = snapshot.properties[index];
      const updated = {
        ...current,
        inventoryStatus: normalizedStatus,
        updatedAt: new Date().toISOString()
      };
      const audit = {
        ...auditRecord,
        entityId: current.id,
        details: { ...(auditRecord.details || {}), status: normalizedStatus }
      };
      const properties = snapshot.properties.slice();
      properties[index] = updated;
      return {
        properties,
        audit: [...snapshot.audit, audit].slice(-500)
      };
    });
  }

  return Object.freeze({ changeInventoryStatus });
}

module.exports = { createPropertyCommandService };
