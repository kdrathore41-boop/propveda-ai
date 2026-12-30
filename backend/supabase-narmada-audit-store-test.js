'use strict';

const assert = require('assert');
const { SupabaseNarmadaAuditStore } = require('./supabase-narmada-audit-store');

(async () => {
  const calls = [];
  const store = new SupabaseNarmadaAuditStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-secret',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 201, text: async () => '' };
    }
  });
  const result = await store.appendNarmadaAuditEvent('NARMADA_X_REVIEW', '789', { status: 'CANDIDATE' });
  assert(result.eventId);
  assert(calls[0].url.endsWith('/rest/v1/narmada_x_audit_events'));
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.headers.Prefer, 'return=minimal');
  assert.strictEqual(calls[0].options.headers.apikey, 'server-only-secret');
  const row = JSON.parse(calls[0].options.body);
  assert.strictEqual(row.action, 'NARMADA_X_REVIEW');
  assert.strictEqual(row.entity_id, '789');
  assert.deepStrictEqual(row.details, { status: 'CANDIDATE' });


  const atomicCalls = [];
  const atomic = new SupabaseNarmadaAuditStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    fetchImpl: async (url, options) => {
      atomicCalls.push({ url, options });
      const args = JSON.parse(options.body);
      return { ok: true, status: 200, text: async () => JSON.stringify({
        status: args.p_status, event_id: args.p_event_id, created_at: '2026-12-30T00:00:00Z'
      }) };
    }
  });
  const atomicResult = await atomic.recordVillageIdentityResolution(
    'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION', '789', { status: 'VERIFIED' }, 'VERIFIED',
    { reviewerId: 'reviewer-1', keyId: 'key-1' }
  );
  assert(atomicResult.eventId);
  assert(atomicCalls[0].url.endsWith('/rest/v1/rpc/record_narmada_x_village_identity_resolution'));
  const atomicArgs = JSON.parse(atomicCalls[0].options.body);
  assert.strictEqual(atomicArgs.p_reviewer_id, 'reviewer-1');
  assert.strictEqual(atomicArgs.p_key_id, 'key-1');
  await assert.rejects(() => atomic.recordVillageIdentityResolution(
    'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION', '789', {}, 'VERIFIED', null
  ), /requires its signed reviewer identity/);

  const failed = new SupabaseNarmadaAuditStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'unavailable' })
  });
  await assert.rejects(() => failed.appendNarmadaAuditEvent('TEST', '789', {}), /audit insert failed/);
  console.log('Narmada X durable audit store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
