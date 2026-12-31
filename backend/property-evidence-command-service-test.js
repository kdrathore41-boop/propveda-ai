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
  assert.deepStrictEqual(store.commits[0].expected, { audit: 8, evidence: 3 });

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

  // ABPAS import commits profile + planning evidence + audit as one unit.
  const abpasStore = makeStore();
  const abpasService = createPropertyEvidenceCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: abpasStore })
  });
  const property = {
    id: 'abpas-p1', propertyId: 'NX-ABPAS-42',
    sourceKey: 'MP_ABPAS_ARCGIS', sourceRecordId: '42',
    recordType: 'PUBLIC_RECORD_REFERENCE', inventoryStatus: 'INACTIVE'
  };
  const planningEvidence = {
    id: 'abpas-e1', propertyId: 'abpas-p1',
    sourceKey: 'MP_ABPAS_ARCGIS', status: 'NOT_CHECKED',
    verificationMethod: 'READ_ONLY_PUBLIC_ARCGIS_QUERY'
  };
  const importAudit = {
    id: 'abpas-a1', action: 'ABPAS_PUBLIC_RECORD_IMPORTED',
    entityId: 'abpas-p1', details: { sourceRecordId: '42' }
  };
  const imported = await abpasService.importAbpasProfile({
    property, evidenceRecord: planningEvidence, auditRecord: importAudit
  });
  assert.deepStrictEqual(imported.versions, { audit: 9, evidence: 4, properties: 3 });
  assert.strictEqual(abpasStore.data.properties.records[0].id, 'abpas-p1');
  assert.strictEqual(abpasStore.data.evidence.records.at(-1).status, 'NOT_CHECKED');
  assert.strictEqual(abpasStore.data.audit.records.at(-1).action, 'ABPAS_PUBLIC_RECORD_IMPORTED');
  assert.deepStrictEqual(
    abpasStore.commits[0].updates.map(item => item.collection),
    ['audit', 'evidence', 'properties']
  );

  const importCommitCount = abpasStore.commits.length;
  await assert.rejects(
    () => abpasService.importAbpasProfile({
      property: { ...property, id: 'abpas-p2', propertyId: 'NX-ABPAS-43' },
      evidenceRecord: { ...planningEvidence, id: 'abpas-e2', propertyId: 'abpas-p2' },
      auditRecord: { ...importAudit, id: 'abpas-a2', entityId: 'abpas-p2' }
    }),
    error => error.status === 409 && error.existingPropertyId === 'abpas-p1'
  );
  assert.strictEqual(abpasStore.commits.length, importCommitCount, 'duplicate source ID must not commit');

  await assert.rejects(
    () => abpasService.importAbpasProfile({
      property: { ...property, sourceRecordId: '../bad' },
      evidenceRecord: planningEvidence, auditRecord: importAudit
    }),
    /valid server-built ABPAS/
  );
  await assert.rejects(
    () => abpasService.importAbpasProfile({
      property,
      evidenceRecord: { ...planningEvidence, status: 'VERIFIED' },
      auditRecord: importAudit
    }),
    /remain NOT_CHECKED/
  );

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated durable commit failure'); };
  const failingService = createPropertyEvidenceCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(
    () => failingService.importAbpasProfile({
      property, evidenceRecord: planningEvidence, auditRecord: importAudit
    }),
    /simulated durable commit failure/
  );
  assert.deepStrictEqual(failingStore.data.properties.records.map(row => row.id), ['p1']);
  assert.deepStrictEqual(failingStore.data.evidence.records.map(row => row.id), ['e0']);
  assert.strictEqual(failingStore.data.audit.records.length, 0);

  assert.throws(() => createPropertyEvidenceCommandService({ transactionRunner: {} }), /required/);
  console.log('Property/evidence command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
