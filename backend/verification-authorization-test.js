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
const createCaseRoute = server.slice(server.indexOf("app.post('/api/properties/:id/verification-cases',"), server.indexOf("app.post('/api/properties/:id/verification-cases/:caseId/start',"));
const startCaseRoute = server.slice(server.indexOf("app.post('/api/properties/:id/verification-cases/:caseId/start',"), server.indexOf("app.post('/api/properties/:id/verification-cases/:caseId/result',"));
cases.push(
  ['generic evidence creation rejects unattested VERIFIED before persistence',
    evidenceRoute.indexOf('isUnattestedVerifiedWrite(b.status)') >= 0 &&
    evidenceRoute.indexOf('REVIEWER_ATTESTATION_REQUIRED') >= 0 &&
    evidenceRoute.indexOf('isUnattestedVerifiedWrite(b.status)') < evidenceRoute.indexOf("write('evidence'")],
  ['generic evidence ingest rejects unattested VERIFIED before persistence',
    ingestRoute.indexOf('isUnattestedVerifiedWrite(b.status)') >= 0 &&
    ingestRoute.indexOf('REVIEWER_ATTESTATION_REQUIRED') >= 0 &&
    ingestRoute.indexOf('isUnattestedVerifiedWrite(b.status)') < ingestRoute.indexOf("write('evidence'")],
  ['verification check audit does not claim a new VERIFIED write',
    server.includes("audit('PROPERTY_VERIFICATION_CHECKED'") &&
    !server.includes("audit('PROPERTY_VERIFIED'")],
  ['verification case result rejects unattested VERIFIED before case or evidence mutation',
    resultRoute.indexOf('isUnattestedVerifiedWrite(result)') >= 0 &&
    resultRoute.indexOf('REVIEWER_ATTESTATION_REQUIRED') >= 0 &&
    resultRoute.indexOf('isUnattestedVerifiedWrite(result)') < resultRoute.indexOf('applyResult(')],
  ['verification case creation attributes actor to authenticated admin, not request body',
    createCaseRoute.includes("createdBy:'ADMIN_API'") && !createCaseRoute.includes('body.createdBy')],
  ['verification case start ignores client-supplied actor',
    startCaseRoute.includes("appendEvent(row,'CASE_REVIEW_STARTED','ADMIN_API'") && !startCaseRoute.includes('req.body?.actor')],
  ['verification result ignores client-supplied actor',
    resultRoute.includes("const actor='ADMIN_API'") && !resultRoute.includes('req.body?.actor')]
);
for (const [name, ok] of cases) {
  console.log((ok ? 'PASS: ' : 'FAIL: ') + name);
  assert.ok(ok, name);
}
console.log('CB-01 verification authorization tests: ' + cases.length + '/' + cases.length + ' PASS');
