'use strict';

const crypto = require('crypto');
const { COLLECTIONS } = require('./supabase-narmada-collection-store');

function canonicalize(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalize(value[key])).join(',') + '}';
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError('Record contains a non-JSON value.');
  return encoded;
}
function fingerprint(record) {
  return crypto.createHash('sha256').update(canonicalize(record), 'utf8').digest('hex');
}
function countBy(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return counts;
}
function differenceCount(left, right) {
  const a = countBy(left), b = countBy(right);
  let total = 0;
  for (const [key, count] of a) total += Math.max(0, count - (b.get(key) || 0));
  return total;
}

// Compares source JSON arrays with a read-only durable-store snapshot.
// Output contains counts and hashes only; record contents/PII are never copied.
function reconcileLegacyCollections(source, target) {
  if (!source || typeof source !== 'object' || Array.isArray(source) ||
      !target || typeof target !== 'object' || Array.isArray(target)) {
    throw new TypeError('Source and target collection maps are required.');
  }
  const expected = [...COLLECTIONS].sort();
  for (const [label, input] of [['source', source], ['target', target]]) {
    const keys = Object.keys(input).sort();
    const missing = expected.filter(name => !Object.prototype.hasOwnProperty.call(input, name));
    const unsupported = keys.filter(name => !COLLECTIONS.includes(name));
    if (missing.length || unsupported.length) {
      const error = new Error(label + ' collection inventory is incomplete or unsupported.');
      error.missingCollections = missing;
      error.unsupportedCollections = unsupported;
      throw error;
    }
  }

  const collections = {};
  let sourceTotal = 0, targetTotal = 0, exact = 0;
  for (const name of COLLECTIONS) {
    const sourceRows = source[name], targetEntry = target[name];
    const targetRows = Array.isArray(targetEntry) ? targetEntry : targetEntry && targetEntry.records;
    if (!Array.isArray(sourceRows) || !Array.isArray(targetRows)) {
      throw new TypeError('Source and target records must be arrays: ' + name);
    }
    const sourceHashes = sourceRows.map(fingerprint);
    const targetHashes = targetRows.map(fingerprint);
    const sourceIds = sourceRows.filter(row => row && typeof row.id === 'string' && row.id.trim()).map(row => row.id);
    const targetIds = targetRows.filter(row => row && typeof row.id === 'string' && row.id.trim()).map(row => row.id);
    const duplicateIds = values => [...countBy(values)].filter(([, count]) => count > 1).reduce((sum, [, count]) => sum + count - 1, 0);
    const sourceHash = fingerprint(sourceRows);
    const targetHash = fingerprint(targetRows);
    const missingRecords = differenceCount(sourceHashes, targetHashes);
    const unexpectedRecords = differenceCount(targetHashes, sourceHashes);
    const same = sourceHash === targetHash;
    if (same) exact++;
    sourceTotal += sourceRows.length; targetTotal += targetRows.length;
    collections[name] = Object.freeze({
      sourceCount: sourceRows.length,
      targetCount: targetRows.length,
      missingRecords,
      unexpectedRecords,
      duplicateSourceIds: duplicateIds(sourceIds),
      duplicateTargetIds: duplicateIds(targetIds),
      sourceSha256: sourceHash,
      targetSha256: targetHash,
      exactMatch: same
    });
  }
  return Object.freeze({
    collectionCount: COLLECTIONS.length,
    sourceTotal,
    targetTotal,
    exactCollections: exact,
    mismatchCollections: COLLECTIONS.length - exact,
    readyForCutover: exact === COLLECTIONS.length &&
      COLLECTIONS.every(name => collections[name].duplicateSourceIds === 0 && collections[name].duplicateTargetIds === 0),
    collections: Object.freeze(collections)
  });
}

module.exports = { reconcileLegacyCollections };
