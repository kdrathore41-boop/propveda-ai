'use strict';

const assert = require('assert');
const { createPropertyEvidenceRepository } = require('./property-evidence-repository');

function makeStore() {
  const data = {
    properties: { records: [{ id: 'p1', propertyId: 'PV-1' }], version: 2 },
    evidence: { records: [{ id: 'e1', propertyId: 'p1' }], version: 4 }
  };
  const calls = [];
  return {
    data,
    calls,
    async readCollections(names) {
      calls.push({ type: 'read', names });
      return Object.fromEntries(names.map(name => [name, {
        records: data[name].records.slice(), version: data[name].version
      }]));
    },
    async commitCollections(updates, expected) {
      calls.push({ type: 'commit', updates, expected });
      for (const update of updates) {
        if (data[update.collection].version !== expected[update.collection]) {
          const error = new Error('version conflict');
          error.status = 409;
          throw error;
        }
      }
      const versions = {};
      for (const update of updates) {
        data[update.collection] = { records: update.records.slice(), version: expected[update.collection] + 1 };
        versions[update.collection] = expected[update.collection] + 1;
      }
      return versions;
    }
  };
}

(async () => {
  const store = makeStore();
  const repository = createPropertyEvidenceRepository({ store });

  const properties = await repository.read('properties');
  assert.strictEqual(properties.version, 2);
  assert.deepStrictEqual(properties.records[0], { id: 'p1', propertyId: 'PV-1' });

  const updated = await repository.replace('properties', [{ id: 'p2' }]);
  assert.strictEqual(updated.version, 3);
  assert.strictEqual(store.calls.at(-1).expected.properties, 2);

  const combined = await repository.replacePropertyAndEvidence({
    properties: [{ id: 'p3' }],
    evidence: [{ id: 'e3', propertyId: 'p3' }]
  });
  assert.strictEqual(combined.properties.version, 4);
  assert.strictEqual(combined.evidence.version, 5);
  const commit = store.calls.at(-1);
  assert.deepStrictEqual(commit.updates.map(x => x.collection), ['properties', 'evidence']);
  assert.deepStrictEqual(commit.expected, { properties: 3, evidence: 4 });

  const view = await repository.getPropertyWithEvidence('p3');
  assert.strictEqual(view.property.id, 'p3');
  assert.strictEqual(view.evidence[0].id, 'e3');
  assert.strictEqual(await repository.getPropertyWithEvidence('missing'), null);

  await assert.rejects(() => repository.read('audit'), /Unsupported/);
  await assert.rejects(() => repository.replace('properties', {}), /must be an array/);
  await assert.rejects(() => repository.getPropertyWithEvidence(''), /property ID/);

  const staleStore = makeStore();
  const staleRepository = createPropertyEvidenceRepository({ store: staleStore });
  const originalCommit = staleStore.commitCollections.bind(staleStore);
  staleStore.commitCollections = async (...args) => {
    staleStore.data.properties.version += 1;
    return originalCommit(...args);
  };
  await assert.rejects(() => staleRepository.replace('properties', [{ id: 'lost-update' }]), /version conflict/);

  assert.throws(() => createPropertyEvidenceRepository({ store: {} }), /required/);
  console.log('Property/evidence repository tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
