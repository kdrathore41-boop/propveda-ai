const assert = require('assert');
const { SupabaseLeadStore } = require('./supabase-lead-store');

const calls = [];
const fakeFetch = async (url, options = {}) => {
  calls.push({ url, options });
  let payload = [];
  if (url.includes('lead_submissions?select=payload')) payload = [{ payload: { leadId: 'lead_1', name: 'Test' } }];
  if (url.includes('site_visits?select=*')) payload = [{
    visit_id: 'visit_1', lead_id: 'lead_1', project: 'BARELA',
    scheduled_at: '2026-12-20T10:00:00.000Z', status: 'SCHEDULED',
    previous_lead_status: 'QUALIFIED', assigned_to: 'Team', notes: '',
    feedback: '', created_at: '2026-12-16T10:00:00.000Z', updated_at: '2026-12-16T10:00:00.000Z'
  }];
  if (url.includes('lead_submissions?select=lead_id')) payload = [];
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
};

(async () => {
  const store = new SupabaseLeadStore({ url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret', fetchImpl: fakeFetch });
  assert.strictEqual(store.configured, true);
  assert.deepStrictEqual(await store.listLeads(), [{ leadId: 'lead_1', name: 'Test' }]);
  assert.strictEqual((await store.getLead('lead_1')).leadId, 'lead_1');
  const lead = { leadId: 'lead_2', createdAt: '2026-12-16T10:00:00.000Z', updatedAt: '2026-12-16T10:00:00.000Z' };
  await store.saveLead(lead);
  assert.strictEqual((await store.listVisits('lead_1'))[0].visitId, 'visit_1');
  assert.strictEqual((await store.getVisit('visit_1')).project, 'BARELA');
  const visit = { visitId: 'visit_2', leadId: 'lead_1', project: 'KATANGI', scheduledAt: '2026-12-21T10:00:00.000Z', status: 'SCHEDULED', previousLeadStatus: 'QUALIFIED', createdAt: '2026-12-16T10:00:00.000Z', updatedAt: '2026-12-16T10:00:00.000Z' };
  await store.saveVisit(visit);
  assert(calls.every(x => x.options.headers.apikey === 'server-only-secret'));
  assert(calls.every(x => x.options.headers.Authorization === 'Bearer server-only-secret'));
  assert.strictEqual(calls[2].options.method, 'POST');

  const secretKeyStore = new SupabaseLeadStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'sb_secret_test_key',
    fetchImpl: fakeFetch
  });
  await secretKeyStore.listLeads();
  const secretKeyRequest = calls[calls.length - 1];
  assert.strictEqual(secretKeyRequest.options.headers.apikey, 'sb_secret_test_key');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(secretKeyRequest.options.headers, 'Authorization'), false);

  const emptyStore = new SupabaseLeadStore({ url: '', serviceRoleKey: '', fetchImpl: fakeFetch });
  assert.strictEqual(emptyStore.configured, false);
  console.log('Supabase lead store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
