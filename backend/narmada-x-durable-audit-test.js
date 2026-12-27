'use strict';

const assert = require('assert');
const { SupabaseLeadStore } = require('./supabase-lead-store');

(async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    const row = JSON.parse(options.body);
    return { ok: true, status: 201, text: async () => JSON.stringify([row]) };
  };
  const store = new SupabaseLeadStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-secret',
    fetchImpl
  });
  const details = { status: 'CANDIDATE', reason: 'SYNTHETIC_TEST' };
  const saved = await store.appendNarmadaAuditEvent('NARMADA_X_VILLAGE_IDENTITY_RESOLUTION', '789', details);
  assert(saved.eventId);
  assert.strictEqual(calls.length, 1);
  assert(calls[0].url.endsWith('/rest/v1/narmada_x_audit_events'));
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.headers.Prefer, 'return=representation');
  assert.strictEqual(calls[0].options.headers.apikey, 'server-only-secret');
  const row = JSON.parse(calls[0].options.body);
  assert.strictEqual(row.action, 'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION');
  assert.strictEqual(row.entity_id, '789');
  assert.deepStrictEqual(row.details, details);

  const failedStore = new SupabaseLeadStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'unavailable' })
  });
  await assert.rejects(() => failedStore.appendNarmadaAuditEvent('TEST', '789', {}), /Supabase request failed/);

  const unacknowledgedStore = new SupabaseLeadStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-secret',
    fetchImpl: async () => ({ ok: true, status: 201, text: async () => '[]' })
  });
  await assert.rejects(() => unacknowledgedStore.appendNarmadaAuditEvent('TEST', '789', {}), /not durably acknowledged/);
  console.log('Narmada X durable audit tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
