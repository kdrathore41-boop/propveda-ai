'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { buildReviewerRpcProofFrame } = require('./reviewer-rpc-proof-frame');
const { SupabaseReviewerKeyStore } = require('./supabase-reviewer-key-store');

(async () => {
  const calls = [];
  const eventId = '123e4567-e89b-42d3-a456-426614174000';
  const proofSecret = 'a'.repeat(64);
  const proofConfig = { proofKeysJson: JSON.stringify({ 'hmac-key-v1': proofSecret }), activeProofKeyId: 'hmac-key-v1' };
  const publicPemWithFinalNewline = ['-----BEGIN PUBLIC KEY-----', 'ABC', '-----END PUBLIC KEY-----', ''].join('\n');
  const store = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', ...proofConfig,
    serviceRoleKey: 'server-only-secret',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true, status: 200,
        text: async () => JSON.stringify({
          status: 'REVOKED', event_id: eventId, reviewer_id: 'reviewer-1', key_id: 'key-1'
        })
      };
    }
  });
  const result = await store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1',
    revokedBy: 'owner-reviewer-001', actorKeyId: 'security-key-001', reason: 'KEY_COMPROMISE', eventId
  });
  assert.strictEqual(result.status, 'REVOKED');
  assert.strictEqual(calls.length, 1);
  assert(calls[0].url.endsWith('/rest/v1/rpc/revoke_narmada_x_reviewer_key'));
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.headers.apikey, 'server-only-secret');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer server-only-secret');
  const revokeBody = JSON.parse(calls[0].options.body);
  assert.deepStrictEqual({
    p_reviewer_id: revokeBody.p_reviewer_id, p_key_id: revokeBody.p_key_id,
    p_revoked_by: revokeBody.p_revoked_by, p_actor_key_id: revokeBody.p_actor_key_id,
    p_reason: revokeBody.p_reason, p_event_id: revokeBody.p_event_id
  }, {
    p_reviewer_id: 'reviewer-1', p_key_id: 'key-1',
    p_revoked_by: 'owner-reviewer-001', p_actor_key_id: 'security-key-001', p_reason: 'KEY_COMPROMISE', p_event_id: eventId
  });
  assert.strictEqual(revokeBody.p_proof_key_id, 'hmac-key-v1');
  assert.strictEqual(typeof revokeBody.p_proof_issued_at, 'string');
  const expectedFrame = buildReviewerRpcProofFrame('revoke', revokeBody);
  assert.strictEqual(revokeBody.p_proof_mac,
    crypto.createHmac('sha256', Buffer.from(proofSecret, 'hex')).update(expectedFrame).digest('hex'));

  const readCalls = [];
  const registry = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', ...proofConfig, serviceRoleKey: 'sb_secret_test',
    fetchImpl: async (url, options) => {
      readCalls.push({ url, options });
      return {
        ok: true, status: 200,
        text: async () => JSON.stringify([{
          reviewer_id: 'reviewer-1', key_id: 'key-1',
          public_key_pem: 'PUBLIC KEY', status: 'REVOKED', can_revoke_keys: false, can_register_keys: true,
          valid_from: '2026-01-01T00:00:00.000Z',
          valid_until: '2027-01-01T00:00:00.000Z',
          revoked_at: '2026-12-28T08:00:00.000Z',
          revoked_by: 'owner-reviewer-001',
          revocation_reason: 'KEY_COMPROMISE',
          retired_at: null, retired_by: null, retirement_reason: null
        }])
      };
    }
  });
  const keys = await registry.listReviewerKeys();
  assert.strictEqual(readCalls.length, 1);
  assert.strictEqual(readCalls[0].options.headers.apikey, 'sb_secret_test');
  assert.strictEqual(readCalls[0].options.headers.Authorization, undefined);
  assert.strictEqual(keys[0].status, 'REVOKED');
  assert.strictEqual(keys[0].enabled, false);
  assert.strictEqual(keys[0].canRegisterKeys, true);
  assert.strictEqual(keys[0].revokedBy, 'owner-reviewer-001');

  const failure = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', ...proofConfig, serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: false, status: 409, text: async () => 'key is not active' })
  });
  await assert.rejects(() => failure.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: 'test', eventId
  }), /Reviewer key revocation failed/);

  const noAck = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', ...proofConfig, serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ status: 'ERROR' }) })
  });
  await assert.rejects(() => noAck.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: 'test', eventId
  }), /not durably acknowledged/);

  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: '', reason: 'test', eventId
  }), /required/);
  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: ' reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: 'test', eventId
  }), /leading or trailing whitespace/);
  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: 'é'.repeat(251), eventId
  }), /UTF-8 byte limit/);
  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: 'é', eventId
  }), /NFC/);
  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: 'nul' + String.fromCharCode(0) + 'byte', eventId
  }), /NUL/);
  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'security-key-001', reason: String.fromCharCode(0xD800), eventId
  }), /malformed Unicode/);

  const registrationCalls = [];
  const registrationStore = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', ...proofConfig, serviceRoleKey: 'sb_secret_registration',
    fetchImpl: async (url, options) => {
      registrationCalls.push({ url, options });
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'REGISTERED', event_id: eventId, reviewer_id: 'reviewer-2', key_id: 'key-2', can_revoke_keys: false, can_register_keys: false }) };
    }
  });
  const registration = await registrationStore.registerReviewerKey({
    reviewerId: 'reviewer-2', keyId: 'key-2', publicKeyPem: publicPemWithFinalNewline,
    canRevokeKeys: false, canRegisterKeys: false, validFrom: '2026-12-28T00:00:00.000Z', validUntil: '2027-12-28T00:00:00.000Z',
    registeredBy: 'owner-reviewer-001', actorKeyId: 'security-key-001', reason: 'ONBOARDING', eventId
  });
  assert.strictEqual(registration.status, 'REGISTERED');
  assert.strictEqual(registrationCalls.length, 1);
  assert(registrationCalls[0].url.endsWith('/rest/v1/rpc/register_narmada_x_reviewer_key'));
  assert.strictEqual(registrationCalls[0].options.headers.Authorization, undefined);
  assert.strictEqual(JSON.parse(registrationCalls[0].options.body).p_registered_by, 'owner-reviewer-001');
  assert.strictEqual(JSON.parse(registrationCalls[0].options.body).p_can_revoke_keys, false);
  assert.strictEqual(JSON.parse(registrationCalls[0].options.body).p_can_register_keys, false);
  const registrationBody = JSON.parse(registrationCalls[0].options.body);
  assert.strictEqual(registrationBody.p_proof_key_id, 'hmac-key-v1');
  assert.strictEqual(registrationBody.p_proof_mac,
    crypto.createHmac('sha256', Buffer.from(proofSecret, 'hex'))
      .update(buildReviewerRpcProofFrame('register', registrationBody)).digest('hex'));
  await assert.rejects(() => registrationStore.registerReviewerKey({
    reviewerId: 'reviewer-3', keyId: 'key-3', publicKeyPem: publicPemWithFinalNewline,
    canRevokeKeys: false, canRegisterKeys: true, validFrom: '2026-12-28T00:00:00.000Z', validUntil: '2027-12-28T00:00:00.000Z',
    registeredBy: 'owner-reviewer-001', actorKeyId: 'security-key-001', reason: 'ONBOARDING', eventId: '123e4567-e89b-42d3-a456-426614174006'
  }), /only be granted by the database operator/);
  assert.strictEqual(registrationCalls.length, 1, 'owner-only registrar grants must not reach PostgREST');
  assert.strictEqual(JSON.parse(registrationCalls[0].options.body).p_public_key_pem, publicPemWithFinalNewline,
    'the PEM bytes must not be silently trimmed or rewritten');
  await assert.rejects(() => registrationStore.registerReviewerKey({
    reviewerId: 'reviewer-2', keyId: 'key-2', publicKeyPem: ' ' + publicPemWithFinalNewline,
    validFrom: '2026-12-28T00:00:00.000Z', validUntil: '2027-12-28T00:00:00.000Z',
    registeredBy: 'owner-reviewer-001', actorKeyId: 'security-key-001', reason: 'ONBOARDING', eventId
  }), /leading or extra trailing whitespace/);
  await assert.rejects(() => registrationStore.registerReviewerKey({
    reviewerId: 'reviewer-2', keyId: 'key-2', publicKeyPem: '-----BEGIN PRIVATE KEY-----BAD',
    validFrom: '2026-12-28T00:00:00.000Z', validUntil: '2027-12-28T00:00:00.000Z',
    registeredBy: 'owner-reviewer-001', actorKeyId: 'security-key-001', reason: 'ONBOARDING', eventId
  }), /Only a PEM-encoded public key/);

  const rotationCalls = [];
  const rotationStore = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', ...proofConfig, serviceRoleKey: 'sb_secret_rotation',
    fetchImpl: async (url, options) => { rotationCalls.push({ url, options }); return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'ROTATED', registration_event_id: '123e4567-e89b-42d3-a456-426614174001', retirement_event_id: '123e4567-e89b-42d3-a456-426614174002' }) }; }
  });
  const rotation = await rotationStore.rotateReviewerKey({ reviewerId: 'reviewer-2', oldKeyId: 'old-key', newKeyId: 'new-key', newPublicKeyPem: '-----BEGIN PUBLIC KEY-----\\nABC\\n-----END PUBLIC KEY-----', validFrom: '2026-12-28T00:00:00.000Z', validUntil: '2027-12-28T00:00:00.000Z', rotatedBy: 'registrar', actorKeyId: 'registrar-key', reason: 'SCHEDULED_ROTATION', registrationEventId: '123e4567-e89b-42d3-a456-426614174001', retirementEventId: '123e4567-e89b-42d3-a456-426614174002' });
  assert.strictEqual(rotation.status, 'ROTATED');
  assert.strictEqual(rotationCalls.length, 1);
  assert(rotationCalls[0].url.endsWith('/rest/v1/rpc/rotate_narmada_x_reviewer_key'));
  const rotationBody = JSON.parse(rotationCalls[0].options.body);
  assert.strictEqual(rotationBody.p_old_key_id, 'old-key');
  assert.strictEqual(rotationBody.p_new_key_id, 'new-key');
  assert.notStrictEqual(rotationBody.p_registration_event_id, rotationBody.p_retirement_event_id);
  assert.strictEqual(rotationBody.p_proof_key_id, 'hmac-key-v1');
  assert.strictEqual(rotationBody.p_proof_mac,
    crypto.createHmac('sha256', Buffer.from(proofSecret, 'hex'))
      .update(buildReviewerRpcProofFrame('rotate', rotationBody)).digest('hex'));

  const unconfiguredProofStore = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => { throw new Error('RPC must not be called without HMAC config'); }
  });
  await assert.rejects(() => unconfiguredProofStore.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'admin-key', reason: 'test', eventId
  }), /proof signing is not configured/);

  const malformedProofStore = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    proofKeysJson: JSON.stringify({ 'hmac-key-v1': 'short' }), activeProofKeyId: 'hmac-key-v1',
    fetchImpl: async () => { throw new Error('RPC must not be called with malformed HMAC key'); }
  });
  await assert.rejects(() => malformedProofStore.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', actorKeyId: 'admin-key', reason: 'test', eventId
  }), /proof key is unavailable/);

  const inheritedProofKeyStore = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    proofKeysJson: '{}', activeProofKeyId: 'toString',
    fetchImpl: async () => { throw new Error('RPC must not be called for inherited HMAC key properties'); }
  });
  await assert.rejects(() => inheritedProofKeyStore.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin',
    actorKeyId: 'admin-key', reason: 'test', eventId
  }), /proof key is unavailable/);

  console.log('Supabase reviewer key store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
