const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { executeAuditedSourceOperation } = require('./source-check-lifecycle');

async function main() {
  const events = [];
  let executed = false;
  const success = await executeAuditedSourceOperation({
    audit: (...args) => events.push(args),
    operation: 'SOURCE_CHECK',
    entityId: 'property-1',
    sourceKey: 'MP_BHULEKH',
    transport: 'POST',
    correlationId: 'corr-success',
    execute: async () => { executed = true; return { ok: true, connector: { status: 'PUBLIC_CITIZEN_ROUTE_AVAILABLE' } }; },
    successDetails: value => ({ executionKind: value.connector.runtimePublicFetch?.ok === true ? 'DATA_RETRIEVED' : 'MANUAL_LOOKUP_ONLY', dataRetrieved: value.connector.runtimePublicFetch?.ok === true })
  });
  assert.strictEqual(success.ok, true);
  assert.strictEqual(executed, true);
  assert.deepStrictEqual(events.map(x => x[0]), ['SOURCE_CHECK_REQUESTED','SOURCE_CHECK_SUCCEEDED']);
  assert.strictEqual(events[0][2].correlationId, 'corr-success');
  assert.strictEqual(events[1][2].executionKind, 'MANUAL_LOOKUP_ONLY');
  assert.strictEqual(events[1][2].dataRetrieved, false, 'manual lookup instructions must not be logged as retrieved data');

  events.length = 0;
  const failed = await executeAuditedSourceOperation({
    audit: (...args) => events.push(args),
    operation: 'SOURCE_CHECK',
    entityId: 'property-1',
    sourceKey: 'MP_BHULEKH',
    transport: 'POST',
    correlationId: 'corr-failed',
    execute: async () => ({ ok: false, error: 'upstream unavailable' })
  });
  assert.strictEqual(failed.ok, false);
  assert.deepStrictEqual(events.map(x => x[0]), ['SOURCE_CHECK_REQUESTED','SOURCE_CHECK_FAILED']);

  events.length = 0;
  const thrown = await executeAuditedSourceOperation({
    audit: (...args) => events.push(args),
    operation: 'SOURCE_CHECK',
    entityId: 'property-1',
    sourceKey: 'MP_ABPAS',
    transport: 'POST',
    correlationId: 'corr-thrown',
    execute: async () => { throw Object.assign(new Error('network down'), { code: 'ETIMEDOUT' }); }
  });
  assert.strictEqual(thrown.ok, false);
  assert.deepStrictEqual(events.map(x => x[0]), ['SOURCE_CHECK_REQUESTED','SOURCE_CHECK_FAILED']);
  assert.strictEqual(events[1][2].errorCode, 'ETIMEDOUT');

  let calledAfterAuditFailure = false;
  await assert.rejects(() => executeAuditedSourceOperation({
    audit: () => { throw new Error('audit storage unavailable'); },
    operation: 'SOURCE_CHECK',
    entityId: 'property-1',
    sourceKey: 'MP_ABPAS',
    transport: 'POST',
    correlationId: 'corr-audit-failure',
    execute: async () => { calledAfterAuditFailure = true; return { ok: true }; }
  }));
  assert.strictEqual(calledAfterAuditFailure, false, 'external operation must not run when REQUESTED audit cannot be stored');

  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const getStart = server.indexOf("app.get('/api/properties/:id/source-check/:key'");
  const getEnd = server.indexOf("app.post('/api/properties/:id/source-check/:key/ingest'", getStart);
  const getRoute = getStart >= 0 && getEnd >= 0 ? server.slice(getStart, getEnd) : '';
  assert.ok(getRoute.includes('res.status(405)'), 'GET source-check must be method-rejected');
  assert.ok(!getRoute.includes('runConnector('), 'GET source-check must not execute a connector');
  const headStart = server.indexOf("app.head('/api/properties/:id/source-check/:key'");
  const headEnd = server.indexOf("\n});", headStart);
  const headRoute = headStart >= 0 && headEnd >= 0 ? server.slice(headStart, headEnd + 4) : '';
  assert.ok(headRoute.includes('res.status(405)'), 'HEAD source-check must be method-rejected');
  assert.ok(!headRoute.includes('runConnector('), 'HEAD source-check must not execute a connector');
  console.log('Source-check lifecycle tests: PASS');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
