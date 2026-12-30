'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { fingerprint } = require('./provenance');
const { buildReviewAttestationPayload } = require('./review-attestation');
const { createSupabaseBackedVillageIdentityResolver } = require('./supabase-backed-village-identity');

(async () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const now = new Date();
  const isoNow = now.toISOString();
  const recordPayload = {
    districtLgdCode: '123',
    tehsilLgdCode: '456',
    villageLgdCode: '123456',
    officialName: 'Barela'
  };
  const evidence = {
    sourceType: 'GOVERNMENT_OFFICIAL',
    sourceKey: 'MP_LGD_TEST',
    sourceAuthority: 'Government of Madhya Pradesh',
    sourceReference: 'LGD-TEST-123',
    sourceUrl: 'https://lgd.example.gov.in/villages/123456',
    reportDate: isoNow,
    retrievedAt: isoNow,
    recordPayload,
    recordFingerprint: fingerprint(recordPayload)
  };
  const mapping = {
    districtLgdCode: '123',
    tehsilLgdCode: '456',
    villageLgdCode: '123456',
    officialName: 'Barela',
    evidence
  };
  const attestation = {
    algorithm: 'Ed25519',
    reviewerId: 'reviewer-1',
    keyId: 'key-1',
    reviewedAt: new Date(Date.now() + 1000).toISOString(),
    policyVersion: 'policy-v1'
  };
  const payload = buildReviewAttestationPayload(evidence, mapping, attestation);
  attestation.signature = crypto.sign(null, Buffer.from(JSON.stringify(payload)), pair.privateKey).toString('base64');
  evidence.reviewAttestation = attestation;

  let keyStatus = 'ACTIVE';
  let reads = 0;
  const keyStore = {
    listReviewerKeys: async () => {
      reads++;
      return [{
        reviewerId: 'reviewer-1',
        keyId: 'key-1',
        publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }),
        status: keyStatus,
        enabled: keyStatus === 'ACTIVE',
        canRevokeKeys: false,
        validFrom: new Date(Date.now() - 60_000).toISOString(),
        validUntil: new Date(Date.now() + 60 * 60_000).toISOString()
      }];
    }
  };
  const options = {
    sourceRegistry: [{
      key: 'MP_LGD_TEST',
      authority: 'Government of Madhya Pradesh',
      baseUrl: 'https://lgd.example.gov.in'
    }],
    trustedSourcePolicies: [{
      sourceKey: 'MP_LGD_TEST',
      enabled: true,
      sourceUrl: 'https://lgd.example.gov.in',
      allowedOrigins: ['https://lgd.example.gov.in']
    }],
    policyVersion: 'policy-v1',
    keyStore
  };
  const resolve = createSupabaseBackedVillageIdentityResolver(options);
  const input = { villageName: 'Barela' };

  const active = await resolve(input, [mapping]);
  assert.strictEqual(active.status, 'VERIFIED');
  assert.strictEqual(reads, 1);

  keyStatus = 'REVOKED';
  const revoked = await resolve(input, [mapping]);
  assert.strictEqual(revoked.status, 'CANDIDATE');
  assert.strictEqual(revoked.reason, 'DURABLE_REVIEWER_CONFIGURATION_INVALID');
  assert.strictEqual(reads, 2);

  const unavailable = createSupabaseBackedVillageIdentityResolver({
    ...options,
    keyStore: { listReviewerKeys: async () => { throw new Error('offline'); } }
  });
  const failed = await unavailable(input, [mapping]);
  assert.strictEqual(failed.status, 'CANDIDATE');
  assert.strictEqual(failed.reason, 'DURABLE_REVIEWER_REGISTRY_UNAVAILABLE');

  console.log('Supabase-backed village identity tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
