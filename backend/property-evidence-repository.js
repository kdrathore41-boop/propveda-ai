'use strict';

const ALLOWED = new Set(['properties', 'evidence']);

function createPropertyEvidenceRepository({ store }) {
  if (!store || typeof store.readCollections !== 'function' || typeof store.commitCollections !== 'function') {
    throw new TypeError('A configured Narmada X collection store is required.');
  }

  async function read(name) {
    if (!ALLOWED.has(name)) throw new Error('Unsupported property/evidence collection: ' + String(name));
    const result = await store.readCollections([name]);
    const collection = result && result[name];
    if (!collection || !Array.isArray(collection.records) || !Number.isSafeInteger(collection.version) || collection.version < 0) {
      throw new Error('Property/evidence collection response is malformed: ' + name);
    }
    return { records: collection.records, version: collection.version };
  }

  async function replace(name, records) {
    if (!ALLOWED.has(name)) throw new Error('Unsupported property/evidence collection: ' + String(name));
    if (!Array.isArray(records)) throw new TypeError('Collection records must be an array.');
    const current = await read(name);
    const versions = await store.commitCollections(
      [{ collection: name, records }],
      { [name]: current.version }
    );
    return { records, version: versions[name] };
  }

  async function replacePropertyAndEvidence({ properties, evidence }) {
    if (!Array.isArray(properties) || !Array.isArray(evidence)) {
      throw new TypeError('Properties and evidence must both be arrays.');
    }
    const current = await store.readCollections(['properties', 'evidence']);
    for (const name of ALLOWED) {
      if (!current[name] || !Array.isArray(current[name].records) ||
          !Number.isSafeInteger(current[name].version) || current[name].version < 0) {
        throw new Error('Property/evidence collection response is malformed: ' + name);
      }
    }
    const versions = await store.commitCollections([
      { collection: 'properties', records: properties },
      { collection: 'evidence', records: evidence }
    ], {
      properties: current.properties.version,
      evidence: current.evidence.version
    });
    return {
      properties: { records: properties, version: versions.properties },
      evidence: { records: evidence, version: versions.evidence }
    };
  }

  async function getPropertyWithEvidence(propertyId) {
    if (typeof propertyId !== 'string' || !propertyId.trim()) throw new TypeError('A property ID is required.');
    const current = await store.readCollections(['properties', 'evidence']);
    const properties = current.properties?.records;
    const evidence = current.evidence?.records;
    if (!Array.isArray(properties) || !Array.isArray(evidence)) {
      throw new Error('Property/evidence collection response is malformed.');
    }
    const property = properties.find(row => row && (row.id === propertyId || row.propertyId === propertyId)) || null;
    if (!property) return null;
    return {
      property,
      evidence: evidence.filter(row => row && row.propertyId === property.id)
    };
  }

  return Object.freeze({ read, replace, replacePropertyAndEvidence, getPropertyWithEvidence });
}

module.exports = { createPropertyEvidenceRepository };
