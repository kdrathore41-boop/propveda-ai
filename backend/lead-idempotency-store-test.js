const assert = require('assert');
const { LeadIdempotencyStore } = require('./lead-idempotency-store');

const rows = new Map();
const calls = [];
const fakeFetch = async (url, options = {}) => {
  calls.push({ url, options });
  const method = options.method || 'GET';
  const key = decodeURIComponent((url.match(/idempotency_key=eq\.([^&]+)/) || [])[1] || '');
  let result = [];
  if (method === 'POST') {
    const body = JSON.parse(options.body);
    if (!rows.has(body.idempotency_key)) {
      rows.set(body.idempotency_key, { ...body, response: null, completed_at: null });
      result = [rows.get(body.idempotency_key)];
    }
  } else if (method === 'PATCH') {
    const body = JSON.parse(options.body);
    const row = rows.get(key);
    if (row) Object.assign(row, body);
  } else if (method === 'GET' || !method) {
    if (rows.has(key)) result = [rows.get(key)];
  }
  return { ok: true, status: 200, text: async () => JSON.stringify(result) };
};

(async () => {
  const store = new LeadIdempotencyStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-secret',
    fetchImpl: fakeFetch
  });
  assert.strictEqual(store.configured, true);
  assert.deepStrictEqual(await store.begin('key-1', 'hash-a'), { state: 'NEW' });
  assert.deepStrictEqual(await store.begin('key-1', 'hash-a'), { state: 'PROCESSING' });
  assert.deepStrictEqual(await store.begin('key-1', 'hash-b'), { state: 'CONFLICT' });
  const response = { accepted: true, leadReference: 'lead_test' };
  await store.complete('key-1', response);
  assert.deepStrictEqual(await store.begin('key-1', 'hash-a'), { state: 'REPLAY', response });
  assert(calls.every(call => call.options.headers.apikey === 'server-only-secret'));
  assert(calls.every(call => call.options.headers.Authorization === 'Bearer server-only-secret'));
  const empty = new LeadIdempotencyStore({ url: '', serviceRoleKey: '', fetchImpl: fakeFetch });
  assert.strictEqual(empty.configured, false);
  console.log('Lead idempotency store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
