'use strict';

// Shared optimistic transaction boundary for route services.
// The mutator is pure: it receives a snapshot and must return complete arrays
// for every collection it intends to update. The SQL RPC commits them atomically.
function deepFreeze(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  Object.values(value).forEach(item => deepFreeze(item, seen));
  return Object.freeze(value);
}

function createNarmadaTransactionRunner({ store }) {
  if (!store || typeof store.readCollections !== 'function' || typeof store.commitCollections !== 'function') {
    throw new TypeError('A configured Narmada X collection store is required.');
  }

  async function run(collectionNames, mutator) {
    if (!Array.isArray(collectionNames) || collectionNames.length === 0 ||
        collectionNames.some(name => typeof name !== 'string' || !name.trim()) ||
        new Set(collectionNames).size !== collectionNames.length) {
      throw new TypeError('Unique collection names are required.');
    }
    if (typeof mutator !== 'function') throw new TypeError('A transaction mutator is required.');

    const snapshot = await store.readCollections(collectionNames);
    const records = {};
    const expectedVersions = {};
    for (const name of collectionNames) {
      const entry = snapshot && snapshot[name];
      if (!entry || !Array.isArray(entry.records) ||
          !Number.isSafeInteger(entry.version) || entry.version < 0) {
        throw new Error('Malformed transaction snapshot: ' + name);
      }
      records[name] = deepFreeze(entry.records);
      expectedVersions[name] = entry.version;
    }

    const updates = await mutator(Object.freeze(records));
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw new TypeError('Transaction mutator must return a collection map.');
    }
    const updateNames = Object.keys(updates);
    if (updateNames.length === 0 || updateNames.some(name => !collectionNames.includes(name))) {
      throw new Error('Transaction may update only requested collections.');
    }
    for (const name of updateNames) {
      if (!Array.isArray(updates[name])) throw new TypeError('Transaction updates must be arrays: ' + name);
    }

    const committedVersions = await store.commitCollections(
      updateNames.sort().map(collection => ({ collection, records: updates[collection] })),
      Object.fromEntries(updateNames.map(name => [name, expectedVersions[name]]))
    );
    for (const name of updateNames) {
      if (!committedVersions || Number(committedVersions[name]) !== expectedVersions[name] + 1) {
        throw new Error('Transaction commit was not acknowledged: ' + name);
      }
    }
    return {
      records: updates,
      versions: Object.fromEntries(updateNames.map(name => [name, Number(committedVersions[name])]))
    };
  }

  return Object.freeze({ run });
}

module.exports = { createNarmadaTransactionRunner };
