'use strict';

const crypto = require('crypto');
const { COLLECTIONS } = require('./supabase-narmada-collection-store');

// Read-only legacy JSON inventory. This deliberately produces no database writes.
function buildLegacyImportManifest(collections) {
  if (!collections || typeof collections !== 'object' || Array.isArray(collections)) {
    throw new TypeError('Legacy collections must be supplied as an object.');
  }
  const supplied = Object.keys(collections).sort();
  const expected = [...COLLECTIONS].sort();
  const missing = expected.filter(name => !Object.prototype.hasOwnProperty.call(collections, name));
  const unsupported = supplied.filter(name => !COLLECTIONS.includes(name));
  if (missing.length || unsupported.length) {
    const error = new Error('Legacy collection inventory is incomplete or contains unsupported names.');
    error.missingCollections = missing;
    error.unsupportedCollections = unsupported;
    throw error;
  }

  const manifest = {};
  for (const name of COLLECTIONS) {
    const records = collections[name];
    if (!Array.isArray(records)) throw new TypeError('Legacy collection must be a JSON array: ' + name);
    let serialized;
    try {
      serialized = JSON.stringify(records);
      if (serialized === undefined || !Array.isArray(JSON.parse(serialized))) throw new Error('not a JSON array');
    } catch (_) {
      throw new TypeError('Legacy collection is not safely JSON-serializable: ' + name);
    }
    manifest[name] = Object.freeze({
      recordCount: records.length,
      serializedBytes: Buffer.byteLength(serialized, 'utf8'),
      sha256: crypto.createHash('sha256').update(serialized, 'utf8').digest('hex')
    });
  }
  return Object.freeze({
    collectionCount: COLLECTIONS.length,
    totalRecords: Object.values(manifest).reduce((sum, item) => sum + item.recordCount, 0),
    collections: Object.freeze(manifest)
  });
}

module.exports = { buildLegacyImportManifest };
