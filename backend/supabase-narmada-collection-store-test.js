'use strict';

const assert = require('assert');
const { SupabaseNarmadaCollectionStore, COLLECTIONS } = require('./supabase-narmada-collection-store');
const calls = [];
const rows = COLLECTIONS.map(collection_name => ({ collection_name, records: collection_name === 'properties' ? [{ id: 'p1' }] : [], version: 0, updated_at: '2026-12-30T00:00:00.000Z' }));
const fakeFetch = async (url, options = {}) => {
  calls.push({ url, options });
  if (url.includes('narmada_x_collection_state?')) {
    const filter = decodeURIComponent(url.split('collection_name=in.(')[1].split(')')[0]);
    const names = filter.split(',');
    return { ok: true, status: 200, text: async () => JSON.stringify(rows.filter(row => names.includes(row.collection_name))) };
  }
  if (url.includes('rpc/narmada_x_commit_collections')) {
    const body = JSON.parse(options.body);
    const versions = {};
    for (const update of body.p_updates) versions[update.collection] = body.p_expected_versions[update.collection] + 1;
    return { ok: true, status: 200, text: async () => JSON.stringify(versions) };
  }
  return { ok: false, status: 404, text: async () => 'not found' };
};

(async () => {
  const store = new SupabaseNarmadaCollectionStore({ url: 'https://example.supabase.co/', serviceRoleKey: 'service-role-jwt', fetchImpl: fakeFetch });
  assert.strictEqual(store.configured, true);
  const loaded = await store.readCollections(['properties', 'evidence']);
  assert.deepStrictEqual(loaded.properties.records, [{ id: 'p1' }]);
  assert.strictEqual(loaded.evidence.version, 0);
  const versions = await store.commitCollections([
    { collection: 'properties', records: [{ id: 'p2' }] },
    { collection: 'evidence', records: [{ id: 'e2', propertyId: 'p2' }] }
  ], { properties: 0, evidence: 0 });
  assert.deepStrictEqual(versions, { properties: 1, evidence: 1 });
  const commit = calls.find(call => call.url.includes('rpc/narmada_x_commit_collections'));
  assert.strictEqual(commit.options.method, 'POST');
  assert.strictEqual(commit.options.headers.apikey, 'service-role-jwt');
  assert.strictEqual(commit.options.headers.Authorization, 'Bearer service-role-jwt');
  const secretStore = new SupabaseNarmadaCollectionStore({ url: 'https://example.supabase.co', serviceRoleKey: 'sb_secret_test', fetchImpl: fakeFetch });
  await secretStore.readCollection('properties');
  const secretCall = calls[calls.length - 1];
  assert.strictEqual(secretCall.options.headers.apikey, 'sb_secret_test');
  assert.strictEqual(Object.hasOwn(secretCall.options.headers, 'Authorization'), false);
  assert.throws(() => store.validateCollection('unknown'), /Unsupported/);
  await assert.rejects(() => store.readCollections([]), /At least one/);
  await assert.rejects(() => store.commitCollections([{ collection: 'properties', records: [] }], { properties: -1 }), /valid expected version/);
  await assert.rejects(() => store.commitCollections([{ collection: 'properties', records: [] }], { properties: null }), /valid expected version/);
  await assert.rejects(() => store.commitCollections([{ collection: 'properties', records: [] }], { properties: '0' }), /valid expected version/);
  await assert.rejects(() => store.commitCollections([{ collection: 'properties', records: [] }, { collection: 'properties', records: [] }], { properties: 0 }), /Duplicate/);
  const empty = new SupabaseNarmadaCollectionStore({ url: '', serviceRoleKey: '', fetchImpl: fakeFetch });
  assert.strictEqual(empty.configured, false);
  assert.strictEqual(empty.partiallyConfigured, false);
  const partial = new SupabaseNarmadaCollectionStore({ url: 'https://example.supabase.co', serviceRoleKey: '', fetchImpl: fakeFetch });
  assert.strictEqual(partial.partiallyConfigured, true);
  console.log('Supabase Narmada collection store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
