const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const repoRoot = path.join(__dirname, '..');
const adminToken = 'cb01-http-regression-test-token';
const propertyId = 'prop_cb01_http_fixture';
const evidenceId = 'ev_cb01_http_fixture';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readStoreSnapshot(dataDir) {
  return {
    evidence: readJson(path.join(dataDir, 'evidence.json')),
    cases: readJson(path.join(dataDir, 'verification_cases.json')),
    audit: readJson(path.join(dataDir, 'audit.json'))
  };
}

function assertStoreUnchanged(dataDir, expected, label) {
  assert.deepStrictEqual(readStoreSnapshot(dataDir), expected, label + ' must not mutate evidence, verification cases, or audit records.');
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address.port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(child, baseUrl) {
  let output = '';
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Temporary HTTP test server did not become ready. Output: ' + output));
    }, 15000);
    const onData = chunk => {
      output += chunk.toString();
      if (output.includes('PropVeda AI MVP running on')) {
        clearTimeout(timeout);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', code => {
      clearTimeout(timeout);
      reject(new Error('Temporary HTTP test server exited with code ' + code + '. Output: ' + output));
    });
  });
}

async function request(baseUrl, route, body, includeAdminToken = true) {
  const headers = { 'content-type': 'application/json' };
  if (includeAdminToken) headers.Authorization = 'Bearer ' + adminToken;
  const response = await fetch(baseUrl + route, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
  let payload = null;
  const text = await response.text();
  try { payload = text ? JSON.parse(text) : null; }
  catch { payload = { raw: text }; }
  return { status: response.status, payload };
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'narmada-x-cb01-http-'));
  const tempBackend = path.join(tempRoot, 'backend');
  const tempData = path.join(tempRoot, 'data');
  const tempFrontend = path.join(tempRoot, 'frontend');
  let child = null;

  try {
    fs.cpSync(path.join(repoRoot, 'backend'), tempBackend, {
      recursive: true,
      filter: source => {
        const segments = source.split(path.sep);
        const basename = path.basename(source);
        return !segments.includes('node_modules') &&
          !segments.includes('.git') &&
          !/^\.env(?:\.|$)/i.test(basename);
      }
    });
    fs.mkdirSync(tempData, { recursive: true });
    fs.mkdirSync(tempFrontend, { recursive: true });
    fs.writeFileSync(path.join(tempFrontend, 'index.html'), '<!doctype html><title>isolated test</title>');
    fs.symlinkSync(path.join(repoRoot, 'backend', 'node_modules'), path.join(tempBackend, 'node_modules'), 'dir');

    const fixtureProperty = {
      id: propertyId,
      propertyId: 'NX-CB01-HTTP-FIXTURE',
      name: 'CB-01 isolated HTTP fixture',
      location: 'Test environment only',
      district: 'Jabalpur',
      khasra: 'TEST-001'
    };
    const fixtureEvidence = {
      id: evidenceId,
      propertyId,
      dimension: 'TITLE',
      observation: 'Controlled test evidence; not a real property record.',
      source: 'CB-01 isolated HTTP regression fixture',
      reference: 'TEST://CB-01/fixture',
      status: 'NOT_CHECKED',
      confidence: 'UNKNOWN',
      createdAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(tempData, 'properties.json'), JSON.stringify([fixtureProperty], null, 2));
    fs.writeFileSync(path.join(tempData, 'evidence.json'), JSON.stringify([fixtureEvidence], null, 2));
    fs.writeFileSync(path.join(tempData, 'audit.json'), JSON.stringify([], null, 2));
    fs.writeFileSync(path.join(tempData, 'verification_cases.json'), JSON.stringify([], null, 2));

    const port = await getFreePort();
    const baseUrl = 'http://127.0.0.1:' + port;
    const safeEnv = {};
    for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'CI', 'LANG', 'LC_ALL', 'SYSTEMROOT', 'WINDIR', 'PATHEXT', 'COMSPEC']) {
      if (process.env[key]) safeEnv[key] = process.env[key];
    }
    const childEnv = {
      ...safeEnv,
      PORT: String(port),
      LEAD_ADMIN_TOKEN: adminToken,
      NODE_ENV: 'test'
    };
    child = spawn(process.execPath, ['server.js'], {
      cwd: tempBackend,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await waitForServer(child, baseUrl);

    const evidencePath = '/api/properties/' + propertyId + '/evidence';
    const ingestPath = '/api/properties/' + propertyId + '/evidence/ingest';
    const casePath = '/api/properties/' + propertyId + '/verification-cases';
    const resultBody = { result: 'VERIFIED', actor: 'TEST_ADMIN', notes: 'Admin token is not reviewer attestation.' };

    const beforeUnauthenticatedWrite = readStoreSnapshot(tempData);
    const noAdmin = await request(baseUrl, evidencePath, {
      dimension: 'TITLE',
      observation: 'Unauthenticated write must not reach the route.',
      source: 'CB-01 test',
      status: 'VERIFIED'
    }, false);
    assert.strictEqual(noAdmin.status, 401, 'Unauthenticated API write must be rejected by the API security guard.');
    assertStoreUnchanged(tempData, beforeUnauthenticatedWrite, 'Unauthenticated evidence write');

    const beforeDirectVerified = readStoreSnapshot(tempData);
    const directVerified = await request(baseUrl, evidencePath, {
      dimension: 'TITLE',
      observation: 'Unattested VERIFIED must not be persisted.',
      source: 'CB-01 test',
      status: 'VERIFIED'
    });
    assert.strictEqual(directVerified.status, 403, 'Admin authorization alone must not permit a generic VERIFIED evidence write.');
    assert.strictEqual(directVerified.payload?.code, 'REVIEWER_ATTESTATION_REQUIRED');
    assertStoreUnchanged(tempData, beforeDirectVerified, 'Direct unattested VERIFIED evidence write');

    const beforeIngestVerified = readStoreSnapshot(tempData);
    const ingestVerified = await request(baseUrl, ingestPath, {
      dimension: 'TITLE',
      observation: 'Unattested VERIFIED ingest must not be persisted.',
      sourceKey: 'MP_BHULEKH',
      status: 'VERIFIED'
    });
    assert.strictEqual(ingestVerified.status, 403, 'Admin authorization alone must not permit a generic VERIFIED evidence ingest.');
    assert.strictEqual(ingestVerified.payload?.code, 'REVIEWER_ATTESTATION_REQUIRED');
    assertStoreUnchanged(tempData, beforeIngestVerified, 'Unattested VERIFIED evidence ingest');

    const createdCase = await request(baseUrl, casePath, {
      evidenceIds: [evidenceId],
      sourceReference: 'TEST://CB-01/reviewer-source',
      createdBy: 'CB01_HTTP_TEST',
      reason: 'Isolated HTTP regression test'
    });
    assert.strictEqual(createdCase.status, 201, 'An authorized admin should be able to create a verification case.');
    const caseId = createdCase.payload?.caseId;
    assert.ok(caseId, 'Verification case response must include a caseId.');

    const beforeRejectedResult = readStoreSnapshot(tempData);
    const caseResultPath = casePath + '/' + encodeURIComponent(caseId) + '/result';
    const verifiedResult = await request(baseUrl, caseResultPath, resultBody);
    assert.strictEqual(verifiedResult.status, 403, 'An admin token must not substitute for cryptographic reviewer attestation.');
    assert.strictEqual(verifiedResult.payload?.code, 'REVIEWER_ATTESTATION_REQUIRED');

    assertStoreUnchanged(tempData, beforeRejectedResult, 'Rejected verification-case VERIFIED result');

    const allowedResults = [
      { result: 'PARTIALLY_VERIFIED', expectedEvidenceStatus: 'PARTIALLY_VERIFIED' },
      { result: 'UNVERIFIED', expectedEvidenceStatus: 'UNRESOLVED' },
      { result: 'CONFLICT', expectedEvidenceStatus: 'CONFLICTING' }
    ];
    for (const item of allowedResults) {
      const response = await request(baseUrl, caseResultPath, {
        result: item.result,
        actor: 'CB01_HTTP_TEST',
        notes: 'Non-VERIFIED result regression case.'
      });
      assert.strictEqual(response.status, 200, item.result + ' should remain available through the verification workflow.');
      const evidence = readJson(path.join(tempData, 'evidence.json'));
      const verificationCases = readJson(path.join(tempData, 'verification_cases.json'));
      assert.strictEqual(evidence[0].status, item.expectedEvidenceStatus,
        item.result + ' must map to the expected evidence status.');
      assert.strictEqual(verificationCases[0].result, item.result,
        item.result + ' must persist as the verification case result.');
    }

    console.log('CB-01 HTTP regression scenarios: 5/5 PASS');
  } finally {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 3000);
        child.once('exit', () => {
          clearTimeout(timeout);
          resolve();
        });
      });
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error('CB-01 HTTP regression test failed:', error);
  process.exitCode = 1;
});
