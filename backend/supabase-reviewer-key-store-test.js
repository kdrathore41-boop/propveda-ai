'use strict';

const assert = require('assert');
const { SupabaseReviewerKeyStore } = require('./supabase-reviewer-key-store');

(async () => {
  const calls = [];
  const eventId = '123e4567-e89b-42d3-a456-426614174000';
  const store = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co',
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
    revokedBy: 'owner-reviewer-001', reason: 'KEY_COMPROMISE', eventId
  });
  assert.strictEqual(result.status, 'REVOKED');
  assert.strictEqual(calls.length, 1);
  assert(calls[0].url.endsWith('/rest/v1/rpc/revoke_narmada_x_reviewer_key'));
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.headers.apikey, 'server-only-secret');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer server-only-secret');
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), {
    p_reviewer_id: 'reviewer-1', p_key_id: 'key-1',
    p_revoked_by: 'owner-reviewer-001', p_reason: 'KEY_COMPROMISE', p_event_id: eventId
  });

  const failure = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: false, status: 409, text: async () => 'key is not active' })
  });
  await assert.rejects(() => failure.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', reason: 'test', eventId
  }), /Reviewer key revocation failed/);

  const noAck = new SupabaseReviewerKeyStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ status: 'ERROR' }) })
  });
  await assert.rejects(() => noAck.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: 'admin', reason: 'test', eventId
  }), /not durably acknowledged/);

  await assert.rejects(() => store.revokeReviewerKey({
    reviewerId: 'reviewer-1', keyId: 'key-1', revokedBy: '', reason: 'test', eventId
  }), /required/);

  console.log('Supabase reviewer key store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
