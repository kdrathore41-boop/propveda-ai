'use strict';

const assert = require('assert');
const crypto = require('crypto');
const express = require('express');
const { fingerprint } = require('./provenance');
const { buildReviewAttestationPayload } = require('./review-attestation');
const { createNarmadaXReviewRouter } = require('./narmada-x-review-routes');

async function withServer(router, run) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/narmada-x/review', router);
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    await run('http://127.0.0.1:' + server.address().port + '/api/narmada-x/review');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

async function run() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const policyVersion = 'narmada-x-durable-test-v1';
  const source = { key: 'SYNTHETIC_GOV_SOURCE', authority: 'Synthetic Government Authority', baseUrl: 'https://records.example.gov' };
  const now = Date.now();
  const iso = offset => new Date(now + offset).toISOString();
  const mapping = { districtLgdCode: '123', tehsilLgdCode: '456', villageLgdCode: '789', officialName: 'Baitla' };
  const recordPayload = { ...mapping };
  const evidence = {
    sourceType: 'GOVERNMENT_OFFICIAL', sourceKey: source.key, sourceAuthority: source.authority,
    sourceReference: 'SYNTHETIC-RECORD-001', sourceUrl: 'https://records.example.gov/villages/789',
    reportDate: iso(-180000), retrievedAt: iso(-120000), recordPayload,
    recordFingerprint: fingerprint(recordPayload)
  };
  const attestation = { reviewerId: 'synthetic-reviewer', keyId: 'synthetic-key-1', algorithm: 'Ed25519', reviewedAt: iso(-60000), policyVersion };
  attestation.signature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewAttestationPayload(evidence, mapping, attestation)), 'utf8'), privateKey).toString('base64');
  evidence.reviewAttestation = attestation;
  const env = {
    NARMADA_X_TRUSTED_SOURCE_REGISTRY_JSON: JSON.stringify([source]),
    NARMADA_X_TRUSTED_SOURCE_POLICIES_JSON: JSON.stringify([{
      sourceKey: source.key, enabled: true, sourceUrl: source.baseUrl, allowedOrigins: ['https://records.example.gov']
    }]),
    NARMADA_X_REVIEW_POLICY_VERSION: policyVersion
  };
  let keyStatus = 'ACTIVE';
  const keyStore = {
    async listReviewerKeys() {
      if (keyStatus === 'UNAVAILABLE') throw new Error('synthetic registry outage');
      return [{
        reviewerId: 'synthetic-reviewer', keyId: 'synthetic-key-1',
        publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
        canRevokeKeys: false, canRegisterKeys: false, status: keyStatus,
        enabled: keyStatus === 'ACTIVE', validFrom: iso(-3600000), validUntil: iso(3600000),
        revokedAt: keyStatus === 'REVOKED' ? iso(-1000) : null,
        revokedBy: keyStatus === 'REVOKED' ? 'synthetic-admin' : null,
        revocationReason: keyStatus === 'REVOKED' ? 'synthetic test revocation' : null
      }];
    }
  };
  const auditEvents = [];
  let failAudit = false;
  const appendAudit = async (...args) => {
    if (failAudit) throw new Error('synthetic audit outage');
    auditEvents.push(args);
  };
  const router = createNarmadaXReviewRouter({ env, keyStore, appendAudit });
  await withServer(router, async base => {
    const payload = { input: { villageName: 'Baitla' }, mappings: [{ ...mapping, evidence }] };
    for (const invalidInput of [null, [], 'Baitla', 123]) {
      const auditCountBefore = auditEvents.length;
      const invalidResponse = await fetch(base + '/village-identity/resolve', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: invalidInput, mappings: payload.mappings })
      });
      assert.strictEqual(invalidResponse.status, 400);
      assert.strictEqual((await invalidResponse.json()).error, 'Input must be an object.');
      assert.strictEqual(auditEvents.length, auditCountBefore);
    }
    const emptyInputResponse = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: {}, mappings: payload.mappings })
    });
    assert.strictEqual(emptyInputResponse.status, 400);
    assert.strictEqual((await emptyInputResponse.json()).error, 'A villageName is required.');

    const verifiedResponse = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    const verified = await verifiedResponse.json();
    assert.strictEqual(verified.status, 'VERIFIED');
    assert.deepStrictEqual(verified.reviewer, {
      reviewerId: 'synthetic-reviewer', keyId: 'synthetic-key-1', algorithm: 'Ed25519',
      reviewedAt: attestation.reviewedAt, evidenceFingerprint: evidence.recordFingerprint
    });
    assert.strictEqual(auditEvents.at(-1)[2].reviewer.reviewerId, 'synthetic-reviewer');

    const tamperedEvidence = { ...evidence, sourceReference: 'TAMPERED-REFERENCE' };
    const tamperedResponse = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { villageName: 'Baitla' }, mappings: [{ ...mapping, evidence: tamperedEvidence }] })
    });
    const tampered = await tamperedResponse.json();
    assert.strictEqual(tampered.status, 'CANDIDATE');
    assert.strictEqual(tampered.reviewer, null);
    assert.strictEqual(auditEvents.at(-1)[2].reviewer, null);

    keyStatus = 'REVOKED';
    const revokedResponse = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    const revoked = await revokedResponse.json();
    assert.strictEqual(revoked.status, 'CANDIDATE');
    assert.strictEqual(revoked.reviewer, null);
    assert.strictEqual(auditEvents.at(-1)[2].reviewer, null);

    keyStatus = 'UNAVAILABLE';
    const unavailableResponse = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    const unavailable = await unavailableResponse.json();
    assert.strictEqual(unavailable.status, 'CANDIDATE');
    assert.strictEqual(unavailable.reason, 'DURABLE_REVIEWER_REGISTRY_UNAVAILABLE');

    keyStatus = 'ACTIVE';
    failAudit = true;
    const auditFailure = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    assert.strictEqual(auditFailure.status, 503);
    assert.strictEqual((await auditFailure.json()).status, 'NOT_ISSUED');
  });

  failAudit = false;
  const invalidConfig = createNarmadaXReviewRouter({
    env: { NARMADA_X_REVIEW_POLICY_VERSION: policyVersion },
    keyStore,
    appendAudit
  });
  keyStatus = 'ACTIVE';
  await withServer(invalidConfig, async base => {
    const response = await fetch(base + '/village-identity/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { villageName: 'Baitla' }, mappings: [{ ...mapping, evidence }] })
    });
    const result = await response.json();
    assert.strictEqual(result.status, 'CANDIDATE');
    assert.strictEqual(result.reason, 'DURABLE_REVIEWER_CONFIGURATION_INVALID');
    assert.strictEqual(result.reviewer, null);
  });

  console.log('Narmada X durable reviewer route tests: PASS');
}

if (require.main === module) run().catch(error => { console.error(error); process.exit(1); });
module.exports = { run };
