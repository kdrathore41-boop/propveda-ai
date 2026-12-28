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
    const address = server.address();
    await run('http://127.0.0.1:' + address.port + '/api/narmada-x/review');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

async function run() {
  const auditEvents = [];
  const appendAudit = (...args) => auditEvents.push(args);
  const unconfigured = createNarmadaXReviewRouter({ env: {}, appendAudit });

  await withServer(unconfigured, async base => {
    const status = await fetch(base + '/status').then(response => response.json());
    assert.strictEqual(status.reviewPipelineConfigured, false);
    const response = await fetch(base + '/village-identity/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        input: { villageName: 'Baitla' },
        mappings: [{ districtLgdCode: '123', tehsilLgdCode: '456', villageLgdCode: '789', officialName: 'Baitla' }]
      })
    });
    const result = await response.json();
    assert.strictEqual(result.status, 'CANDIDATE');
    assert.strictEqual(result.mapping, null);
    assert.strictEqual(auditEvents.length, 1);
    assert.strictEqual(auditEvents[0][2].reviewer, null);
  });

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const policyVersion = 'narmada-x-test-policy-v1';
  const source = {
    key: 'SYNTHETIC_GOV_SOURCE',
    authority: 'Synthetic Government Authority',
    baseUrl: 'https://records.example.gov'
  };
  const now = Date.now();
  const iso = offset => new Date(now + offset).toISOString();
  const mapping = {
    districtLgdCode: '123',
    tehsilLgdCode: '456',
    villageLgdCode: '789',
    officialName: 'Baitla'
  };
  const recordPayload = { ...mapping };
  const evidence = {
    sourceType: 'GOVERNMENT_OFFICIAL',
    sourceKey: source.key,
    sourceAuthority: source.authority,
    sourceReference: 'SYNTHETIC-RECORD-001',
    sourceUrl: 'https://records.example.gov/villages/789',
    reportDate: iso(-180000),
    retrievedAt: iso(-120000),
    recordPayload,
    recordFingerprint: fingerprint(recordPayload)
  };
  const attestation = {
    reviewerId: 'synthetic-reviewer',
    keyId: 'synthetic-key-1',
    algorithm: 'Ed25519',
    reviewedAt: iso(-60000),
    policyVersion
  };
  attestation.signature = crypto.sign(
    null,
    Buffer.from(JSON.stringify(buildReviewAttestationPayload(evidence, mapping, attestation)), 'utf8'),
    privateKey
  ).toString('base64');
  evidence.reviewAttestation = attestation;

  const env = {
    NARMADA_X_TRUSTED_SOURCE_REGISTRY_JSON: JSON.stringify([source]),
    NARMADA_X_TRUSTED_SOURCE_POLICIES_JSON: JSON.stringify([{
      sourceKey: source.key,
      enabled: true,
      sourceUrl: source.baseUrl,
      allowedOrigins: ['https://records.example.gov']
    }]),
    NARMADA_X_REVIEWERS_JSON: JSON.stringify([{
      reviewerId: 'synthetic-reviewer',
      keyId: 'synthetic-key-1',
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
      enabled: true
    }]),
    NARMADA_X_REVIEW_POLICY_VERSION: policyVersion
  };

  const configured = createNarmadaXReviewRouter({ env, appendAudit });
  await withServer(configured, async base => {
    const response = await fetch(base + '/village-identity/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { villageName: 'Baitla' }, mappings: [{ ...mapping, evidence }] })
    });
    const result = await response.json();
    assert.strictEqual(response.status, 200);
    assert.strictEqual(result.status, 'VERIFIED');
    assert.deepStrictEqual(result.mapping, mapping);
    const verifiedAudit = auditEvents[auditEvents.length - 1];
    assert.strictEqual(verifiedAudit[0], 'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION');
    assert.deepStrictEqual(verifiedAudit[2].reviewer, {
      reviewerId: 'synthetic-reviewer',
      keyId: 'synthetic-key-1',
      algorithm: 'Ed25519',
      reviewedAt: attestation.reviewedAt,
      evidenceFingerprint: evidence.recordFingerprint
    });

    const tamperedEvidence = { ...evidence, sourceReference: 'TAMPERED' };
    const tamperedResponse = await fetch(base + '/village-identity/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { villageName: 'Baitla' }, mappings: [{ ...mapping, evidence: tamperedEvidence }] })
    });
    const tampered = await tamperedResponse.json();
    assert.strictEqual(tampered.status, 'CANDIDATE');
    assert.strictEqual(tampered.mapping, null);
    const tamperedAudit = auditEvents[auditEvents.length - 1];
    assert.strictEqual(tamperedAudit[0], 'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION');
    assert.strictEqual(tamperedAudit[2].status, 'CANDIDATE');
    assert.strictEqual(tamperedAudit[2].reviewer, null);
  });

  const noAudit = createNarmadaXReviewRouter({ env });
  await withServer(noAudit, async base => {
    const response = await fetch(base + '/village-identity/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { villageName: 'Baitla' }, mappings: [{ ...mapping, evidence }] })
    });
    assert.strictEqual(response.status, 503);
  });

  console.log('Narmada X backend review route tests: PASS');
}

if (require.main === module) run().catch(error => {
  console.error(error);
  process.exit(1);
});

module.exports = { run };
