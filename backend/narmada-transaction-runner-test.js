'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');

function makeStore() {
  const data = {
    properties: { records: [{ id: 'p1' }], version: 3 },
    evidence: { records: [{ id: 'e1' }], version: 7 },
    audit: { records: [], version: 1 }
  };
  const calls = [];
  return {
    data, calls,
    async readCollections(names) {
      return Object.fromEntries(names.map(name => [name, {
        records: data[name].records.slice(), version: data[name].version
      }]));
    },
    async commitCollections(updates, expected) {
      calls.push({ updates, expected });
      for (const item of updates) {
        if (data[item.collection].version !== expected[item.collection]) {
          const error = new Error('version conflict'); error.status = 409; throw error;
        }
      }
      const versions = {};
      for (const item of updates) {
        data[item.collection] = { records: item.records, version: expected[item.collection] + 1 };
        versions[item.collection] = expected[item.collection] + 1;
      }
      return versions;
    }
  };
}

(async () => {
  const store = makeStore();
  const runner = createNarmadaTransactionRunner({ store });
  const result = await runner.run(['properties', 'evidence', 'audit'], snapshot => ({
    properties: [...snapshot.properties, { id: 'p2' }],
    evidence: [...snapshot.evidence, { id: 'e2', propertyId: 'p2' }],
    audit: [...snapshot.audit, { action: 'PROPERTY_CREATED', propertyId: 'p2' }]
  }));
  assert.deepStrictEqual(result.versions, { properties: 4, evidence: 8, audit: 2 });
  assert.deepStrictEqual(store.calls[0].updates.map(x => x.collection), ['audit', 'evidence', 'properties']);
  assert.deepStrictEqual(store.calls[0].expected, { properties: 3, evidence: 7, audit: 1 });

  await assert.rejects(() => runner.run(['properties'], snapshot => { snapshot.properties[0].id = 'tampered'; return { properties: [] }; }), TypeError);
  await assert.rejects(() => runner.run(['properties'], () => ({ audit: [] })), /only requested/);
  await assert.rejects(() => runner.run(['properties'], () => ({ properties: {} })), /must be arrays/);
  await assert.rejects(() => runner.run(['properties', 'properties'], () => ({ properties: [] })), /Unique/);
  await assert.rejects(() => runner.run([], () => ({})), /Unique/);

  const stale = makeStore();
  const staleRunner = createNarmadaTransactionRunner({ store: stale });
  stale.commitCollections = async (updates, expected) => {
    stale.data.properties.version++;
    if (stale.data.properties.version !== expected.properties) {
      const error = new Error('version conflict'); error.status = 409; throw error;
    }
    return {};
  };
  await assert.rejects(() => staleRunner.run(['properties'], () => ({ properties: [] })), /version conflict/);

  assert.throws(() => createNarmadaTransactionRunner({ store: {} }), /required/);
  console.log('Narmada transaction runner tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
