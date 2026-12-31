'use strict';

const assert = require('assert');
const { createNarmadaTransactionRunner } = require('./narmada-transaction-runner');
const { createReportCommandService } = require('./report-command-service');

function makeStore() {
  const data = {
    properties: { records: [{ id: 'p1', propertyId: 'legacy-p1' }], version: 1 },
    reports: { records: [{ reportId: 'old-rpt', property: { id: 'p1' } }], version: 1 },
    audit: { records: [], version: 1 },
    crm_events: { records: [], version: 1 }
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
      commits.push(updates);
      const versions = {};
      for (const update of updates) {
        data[update.collection] = { records: update.records, version: expected[update.collection] + 1 };
        versions[update.collection] = expected[update.collection] + 1;
      }
      return versions;
    }
  };
}

function input(overrides = {}) {
  const report = { reportId: 'rpt-new', property: { id: 'p1' }, executiveSnapshot: { evidenceCount: 0 }, ...overrides };
  return {
    report,
    requestedPropertyId: 'legacy-p1',
    auditRecord: { id: 'a1', action: 'REPORT_GENERATED', entityId: 'legacy-p1',
      details: { reportId: report.reportId } },
    crmEvent: { id: 'e1', type: 'REPORT_GENERATED', entityId: 'legacy-p1',
      payload: { reportId: report.reportId } }
  };
}

(async () => {
  const store = makeStore();
  const service = createReportCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store })
  });
  const saved = await service.saveReport(input());
  assert.strictEqual(saved.records.reports[1].version, 2);
  assert.strictEqual(saved.records.reports[1].status, 'GENERATED');
  assert.strictEqual(saved.records.reports[1].delivery, 'IN_APP');
  assert.deepStrictEqual(store.commits[0].map(x => x.collection),
    ['audit', 'crm_events', 'reports']);
  assert.strictEqual(store.data.audit.records[0].details.reportId, 'rpt-new');

  const before = store.commits.length;
  await assert.rejects(() => service.saveReport(input({ reportId: 'rpt-missing-property', property: { id: 'missing' } })),
    error => error.status === 404);
  await assert.rejects(() => service.saveReport(input({ reportId: 'old-rpt' })),
    error => error.status === 409);
  assert.strictEqual(store.commits.length, before);

  const failingStore = makeStore();
  failingStore.commitCollections = async () => { throw new Error('simulated commit failure'); };
  const failingService = createReportCommandService({
    transactionRunner: createNarmadaTransactionRunner({ store: failingStore })
  });
  await assert.rejects(() => failingService.saveReport(input()), /simulated commit failure/);
  assert.strictEqual(failingStore.data.reports.records.length, 1);
  assert.strictEqual(failingStore.data.audit.records.length, 0);
  assert.strictEqual(failingStore.data.crm_events.records.length, 0);

  console.log('Report command service tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
