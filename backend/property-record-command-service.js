'use strict';

const ALLOWED_FIELDS = new Set([
  'name', 'location', 'district', 'tehsil', 'khasra', 'coordinates',
  'project', 'developer', 'propertyType', 'price', 'size', 'purpose'
]);

function normalize(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function createPropertyRecordCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function createProperty({ property, auditRecord }) {
    if (!property || typeof property.id !== 'string' || !property.id.trim() ||
        typeof property.name !== 'string' || !property.name.trim() ||
        typeof property.location !== 'string' || !property.location.trim()) {
      throw new TypeError('A property ID, name and location are required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'PROPERTY_CREATED') {
      throw new TypeError('A PROPERTY_CREATED audit record is required.');
    }
    return transactionRunner.run(['properties', 'audit'], snapshot => {
      const duplicate = snapshot.properties.find(row =>
        normalize(row.name) === normalize(property.name) &&
        normalize(row.location) === normalize(property.location) &&
        normalize(row.khasra) === normalize(property.khasra)
      );
      if (duplicate) {
        const error = new Error('A property with the same name, location and khasra already exists.');
        error.status = 409;
        error.existingPropertyId = duplicate.propertyId || duplicate.id;
        throw error;
      }
      return {
        properties: [...snapshot.properties, property],
        audit: [...snapshot.audit, {
          ...auditRecord,
          entityId: property.id,
          details: { ...(auditRecord.details || {}), propertyId: property.propertyId || property.id }
        }].slice(-500)
      };
    });
  }

  async function updateProperty({ propertyId, changes, auditRecord }) {
    if (typeof propertyId !== 'string' || !propertyId.trim()) {
      throw new TypeError('A property ID is required.');
    }
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
        Object.keys(changes).length === 0) {
      throw new TypeError('At least one property change is required.');
    }
    const unsupported = Object.keys(changes).filter(key => !ALLOWED_FIELDS.has(key));
    if (unsupported.length) {
      throw new TypeError('Unsupported property fields: ' + unsupported.join(', '));
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'PROPERTY_UPDATED') {
      throw new TypeError('A PROPERTY_UPDATED audit record is required.');
    }

    return transactionRunner.run(['properties', 'audit'], snapshot => {
      const index = snapshot.properties.findIndex(row =>
        row && (row.id === propertyId || row.propertyId === propertyId)
      );
      if (index < 0) {
        const error = new Error('Property not found.');
        error.status = 404;
        throw error;
      }
      const current = snapshot.properties[index];
      const updated = { ...current, ...changes, updatedAt: new Date().toISOString() };
      if (Object.prototype.hasOwnProperty.call(changes, 'propertyType')) delete updated.type;
      if (Object.prototype.hasOwnProperty.call(changes, 'price')) delete updated.askingPrice;
      if (Object.prototype.hasOwnProperty.call(changes, 'size')) delete updated.area;
      for (const key of Object.keys(updated)) {
        if (updated[key] === undefined) delete updated[key];
      }
      if (!String(updated.name || '').trim() || !String(updated.location || '').trim()) {
        throw new TypeError('Property name and location cannot be empty.');
      }
      const duplicate = snapshot.properties.find((row, rowIndex) =>
        rowIndex !== index &&
        normalize(row.name) === normalize(updated.name) &&
        normalize(row.location) === normalize(updated.location) &&
        normalize(row.khasra) === normalize(updated.khasra)
      );
      if (duplicate) {
        const error = new Error('A property with the same name, location and khasra already exists.');
        error.status = 409;
        error.existingPropertyId = duplicate.propertyId || duplicate.id;
        throw error;
      }
      const properties = snapshot.properties.slice();
      properties[index] = updated;
      return {
        properties,
        audit: [...snapshot.audit, {
          ...auditRecord,
          entityId: current.id,
          details: {
            ...(auditRecord.details || {}),
            changedFields: Object.keys(changes)
          }
        }].slice(-500)
      };
    });
  }

  return Object.freeze({ createProperty, updateProperty });
}

module.exports = { createPropertyRecordCommandService, ALLOWED_FIELDS };
