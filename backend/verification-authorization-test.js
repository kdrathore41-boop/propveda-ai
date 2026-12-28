const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { isUnattestedVerifiedWrite } = require('./verification-authorization');

const cases = [
  ['VERIFIED is blocked', isUnattestedVerifiedWrite('VERIFIED') === true],
  ['lowercase verified is blocked', isUnattestedVerifiedWrite('verified') === true],
  ['whitespace-wrapped VERIFIED is blocked', isUnattestedVerifiedWrite(' VERIFIED ') === true],
  ['partial verification remains available', isUnattestedVerifiedWrite('PARTIALLY_VERIFIED') === false],
  ['unverified remains available', isUnattestedVerifiedWrite('UNVERIFIED') === false],
  ['conflict remains available', isUnattestedVerifiedWrite('CONFLICT') === false],
  ['missing status is not treated as VERIFIED', isUnattestedVerifiedWrite(undefined) === false]
];

const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const evidenceRoute = server.slice(server.indexOf("app.post('/api/properties/:id/evidence',"), server.indexOf("app.post('/api/properties/:id/verify',"));
const ingestRoute = server.slice(server.indexOf("app.post('/api/properties/:id/evidence/ingest',"), server.indexOf("app.get('/api/properties/:id/timeline',"));
const resultRoute = server.slice(server.indexOf("app.post('/api/properties/:id/verification-cases/:caseId/result',"), server.indexOf("app.get('/api/properties/:id/verification-cases/:caseId',"));
cases.push(
  ['generic evidence creation rejects unattested VERIFIED before persistence',
    evidenceRoute.indexOf('isUnattestedVerifiedWrite(b.status)') >= 0 &&
    evidenceRoute.indexOf('REVIEWER_ATTESTATION_REQUIRED') >= 0 &&
    evidenceRoute.indexOf('isUnattestedVerifiedWrite(b.status)') < evidenceRoute.indexOf('write(\'evidence\',rows)')],
  ['generic evidence ingest rejects unattested VERIFIED before persistence',
    ingestRoute.indexOf('isUnattestedVerifiedWrite(b.status)') >= 0 &&
    ingestRoute.indexOf('REVIEWER_ATTESTATION_REQUIRED') >= 0 &&
    ingestRoute.indexOf('isUnattestedVerifiedWrite(b.status)') < ingestRoute.indexOf('write(\'evidence\',rows)')],
  ['verification check audit does not claim a new VERIFIED write',
    server.includes("audit('PROPERTY_VERIFICATION_CHECKED'") &&
    !server.includes("audit('PROPERTY_VERIFIED'")],
  ['verification case result rejects unattested VERIFIED before case or evidence mutation',
    resultRoute.indexOf('isUnattestedVerifiedWrite(result)') >= 0 &&
    resultRoute.indexOf('REVIEWER_ATTESTATION_REQUIRED') >= 0 &&
    resultRoute.indexOf('isUnattestedVerifiedWrite(result)') < resultRoute.indexOf('applyResult(')]
);
for (const [name, ok] of cases) {
  console.log((ok ? 'PASS: ' : 'FAIL: ') + name);
  assert.ok(ok, name);
}
console.log('CB-01 verification authorization tests: ' + cases.length + '/' + cases.length + ' PASS');
