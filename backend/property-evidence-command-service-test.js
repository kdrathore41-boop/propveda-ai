'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createPropertyEvidenceCommandService } = require('./property-evidence-command-service');

function makeStore() {
  const data = {
    properties: { records: [{ id: 'p1', propertyId: 'PV-1' }], version: 2 },
    evidence: { records: [{ id: 'e0', propertyId: 'p1' }], version: 3 },
    audit: { records: [], version: 8 }
  };
  const commits = [];
  return {
    data, commits,
    async readCollections(names) {
      return Object.fromEntries(names.map(name => [name, {
        records: data[name].records.map(row => ({ ...row })), version: data[name].version
      }]));
    },
    async commitCollections(updates, expected) {
      for (const update of updates) {
        if (data[update.collection].version !== expected[update.collection]) {
          const error = new Error('version conflict'); error.status = 409; throw error;
        }
      }
      commits.push({ updates, expected });
      const versions = {};
      for (const update of updates) {
        data[update.collection] = { records: update.records, version: expected[update.collection] + 1 };
        versions[update.collection] = expected[update.collection] + 1;
      }
      return versions;
    }
  };
}

(async () => {
  const store = makeStore();
  const service = createPropertyEvidenceCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  const evidence = { id: 'e1', propertyId: 'PV-1', dimension: 'TITLE', status: 'NOT_CHECKED' };
  const audit = { id: 'a1', action: 'EVIDENCE_ADDED', entityId: 'e1', details: { propertyId: 'PV-1' } };
  const result = await service.appendEvidence({ propertyId: 'PV-1', evidenceRecord: evidence, auditRecord: audit });

  assert.deepStrictEqual(result.versions, { audit: 9, evidence: 4 });
  assert.strictEqual(store.data.evidence.records.at(-1).id, 'e1');
  assert.strictEqual(store.data.audit.records.at(-1).entityId, 'e1');
  assert.deepStrictEqual(store.commits[0].updates.map(item => item.collection), ['audit', 'evidence']);
  assert.deepStrictEqual(store.commits[0].expected, { properties: 2, evidence: 3, audit: 8 });

  const commitCount = store.commits.length;
  await assert.rejects(
    () => service.appendEvidence({
      propertyId: 'missing',
      evidenceRecord: { id: 'e2', propertyId: 'missing' },
      auditRecord: { id: 'a2', action: 'EVIDENCE_ADDED', entityId: 'e2' }
    }),
    error => error.status === 404
  );
  assert.strictEqual(store.commits.length, commitCount, 'missing property must not commit');

  await assert.rejects(
    () => service.appendEvidence({
      propertyId: 'p1',
      evidenceRecord: { id: 'e3', propertyId: 'other' },
      auditRecord: { id: 'a3', action: 'EVIDENCE_ADDED', entityId: 'e3' }
    }),
    /match the property/
  );
  await assert.rejects(
    () => service.appendEvidence({
      propertyId: 'p1',
      evidenceRecord: { id: 'e4', propertyId: 'p1' },
      auditRecord: { id: 'a4', action: 'WRONG_ACTION', entityId: 'e4' }
    }),
    /matching EVIDENCE_ADDED/
  );

  const fullStore = makeStore();
  fullStore.data.audit.records = Array.from({ length: 500 }, (_, i) => ({ id: 'old-' + i }));
  const fullService = createPropertyEvidenceCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: fullStore })
  });
  await fullService.appendEvidence({
    propertyId: 'p1',
    evidenceRecord: { id: 'e5', propertyId: 'p1' },
    auditRecord: { id: 'a5', action: 'EVIDENCE_ADDED', entityId: 'e5' }
  });
  assert.strictEqual(fullStore.data.audit.records.length, 500);
  assert.strictEqual(fullStore.data.audit.records.at(-1).id, 'a5');

  assert.throws(() => createPropertyEvidenceCommandService({ transactionRunner: {} }), /required/);
  console.log('Property/evidence command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
