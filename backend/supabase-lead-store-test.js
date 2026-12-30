const assert = require('assert');
const { SupabaseLeadStore } = require('./supabase-lead-store');
const { extractWhatsAppEvents } = require('./whatsapp-webhook');

const calls = [];


const extractedEvents = extractWhatsAppEvents({
  object: 'whatsapp_business_account',
  entry: [{
    id: 'waba_1',
    changes: [{
      value: {
        metadata: { phone_number_id: 'phone_1' },
        messages: [{ id: 'wamid.inbound1', from: '919999999999', timestamp: '1797590400', type: 'text', text: { body: 'Hello' } }],
        statuses: [{ id: 'wamid.outbound1', recipient_id: '919999999999', status: 'delivered', timestamp: '1797590401' }]
      }
    }]
  }]
}, '2026-12-18T10:00:00.000Z');
assert.strictEqual(extractedEvents.length, 2);
assert.strictEqual(extractedEvents[0].eventType, 'INBOUND_MESSAGE');
assert.strictEqual(extractedEvents[0].text, 'Hello');
assert.strictEqual(extractedEvents[0].dedupeKey, 'message:wamid.inbound1');
assert.strictEqual(extractedEvents[1].eventType, 'MESSAGE_STATUS');
assert.strictEqual(extractedEvents[1].dedupeKey, 'status:wamid.outbound1:delivered');


const fakeFetch = async (url, options = {}) => {
  calls.push({ url, options });
  let payload = [];
  if (url.includes('/rpc/manage_site_visit')) payload = { duplicate: false, visit: { visitId: 'visit_1' } };
  if (url.includes('whatsapp_webhook_events?on_conflict=dedupe_key')) payload = JSON.parse(options.body).map(row => ({ dedupe_key: row.dedupe_key }));
  if (url.includes('lead_submissions?select=payload')) payload = [{ payload: { leadId: 'lead_1', name: 'Test' } }];
  if (url.includes('site_visits?select=*')) payload = [{
    visit_id: 'visit_1', lead_id: 'lead_1', project: 'BARELA',
    scheduled_at: '2026-12-20T10:00:00.000Z', status: 'SCHEDULED',
    previous_lead_status: 'QUALIFIED', assigned_to: 'Team', notes: '',
    feedback: '', request_key: 'legacy-request-123',
    created_at: '2026-12-16T10:00:00.000Z', updated_at: '2026-12-16T10:00:00.000Z'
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
  assert.strictEqual((await store.listVisits('lead_1'))[0].requestKey, 'legacy-request-123');
  assert.strictEqual((await store.getVisit('visit_1')).project, 'BARELA');
  assert.strictEqual((await store.getVisit('visit_1')).requestKey, 'legacy-request-123');
  const visit = { visitId: 'visit_2', leadId: 'lead_1', project: 'KATANGI', scheduledAt: '2026-12-21T10:00:00.000Z', status: 'SCHEDULED', previousLeadStatus: 'QUALIFIED', requestKey: 'save-visit-key-123', createdAt: '2026-12-16T10:00:00.000Z', updatedAt: '2026-12-16T10:00:00.000Z' };
  await store.saveVisit(visit);
  const savedVisitPayload = JSON.parse(calls[calls.length - 1].options.body);
  assert.strictEqual(savedVisitPayload.request_key, 'save-visit-key-123');
  const rpcResult = await store.manageSiteVisit({ action: 'SCHEDULE', leadId: 'lead_1', visit, requestKey: 'request-key-123' });
  assert.strictEqual(rpcResult.visit.visitId, 'visit_1');
  const rpcCall = calls[calls.length - 1];
  assert(rpcCall.url.endsWith('/rest/v1/rpc/manage_site_visit'));
  const rpcBody = JSON.parse(rpcCall.options.body);
  assert.strictEqual(rpcBody.p_action, 'SCHEDULE');
  assert.strictEqual(rpcBody.p_lead_id, 'lead_1');
  assert.strictEqual(rpcBody.p_request_key, 'request-key-123');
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


  const eventStore = new SupabaseLeadStore({ url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret', fetchImpl: fakeFetch });
  const webhookEvents = [{
    dedupeKey: 'message:wamid.test',
    eventType: 'INBOUND_MESSAGE',
    wabaId: 'waba_1',
    phoneNumberId: 'phone_1',
    from: '919999999999',
    messageId: 'wamid.test',
    timestamp: '1797590400',
    messageType: 'text',
    text: 'Hello PropVeda',
    receivedAt: '2026-12-18T10:00:00.000Z'
  }];
  assert.deepStrictEqual(await eventStore.saveWhatsAppEvents(webhookEvents), ['message:wamid.test']);
  const eventRequest = calls[calls.length - 1];
  assert(eventRequest.url.includes('whatsapp_webhook_events?on_conflict=dedupe_key'));
  assert.strictEqual(eventRequest.options.headers.Prefer, 'resolution=ignore-duplicates,return=representation');
  const savedEvent = JSON.parse(eventRequest.options.body)[0];
  assert.strictEqual(savedEvent.dedupe_key, 'message:wamid.test');
  assert.strictEqual(savedEvent.payload.text, 'Hello PropVeda');
  assert.strictEqual(savedEvent.sender_id, '919999999999');

  // A partially completed legacy import must resume without overwriting
  // already-imported records or losing visit idempotency keys.
  const legacyDb = { leads: [], visits: [], visitInsertCount: 0, failOnVisitInsert: 2, importComplete: false };
  const legacyFetch = async (url, options = {}) => {
    let payload = [];
    if (url.includes('legacy_import_state?select=source')) {
      payload = legacyDb.importComplete ? [{ source: 'local_json_leads_visits' }] : [];
    } else if (url.includes('/rpc/manage_site_visit')) {
      const args = JSON.parse(options.body);
      const existing = legacyDb.visits.find(row => row.request_key === args.p_request_key);
      payload = existing
        ? { duplicate: true, visit: { visitId: existing.visit_id, requestKey: existing.request_key } }
        : { duplicate: false, visit: null };
    } else if (url.includes('lead_submissions?select=lead_id')) {
      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get('offset') || 0);
      const limit = Number(parsed.searchParams.get('limit') || 500);
      payload = legacyDb.leads.slice(offset, offset + limit).map(row => ({ lead_id: row.lead_id }));
    } else if (url.includes('site_visits?select=visit_id,request_key')) {
      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get('offset') || 0);
      const limit = Number(parsed.searchParams.get('limit') || 500);
      payload = legacyDb.visits.slice(offset, offset + limit).map(row => ({ visit_id: row.visit_id, request_key: row.request_key }));
    } else if (url.includes('lead_submissions?on_conflict=lead_id')) {
      const row = JSON.parse(options.body);
      if (!legacyDb.leads.some(item => item.lead_id === row.lead_id)) legacyDb.leads.push(row);
    } else if (url.includes('legacy_import_state?on_conflict=source')) {
      legacyDb.importComplete = true;
    } else if (url.includes('site_visits?on_conflict=visit_id')) {
      legacyDb.visitInsertCount++;
      if (legacyDb.visitInsertCount === legacyDb.failOnVisitInsert) {
        throw new Error('simulated interruption during legacy import');
      }
      const row = JSON.parse(options.body);
      if (!legacyDb.visits.some(item => item.visit_id === row.visit_id)) legacyDb.visits.push(row);
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
  };
  const importStore = new SupabaseLeadStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret', fetchImpl: legacyFetch
  });
  const legacyLeads = [
    { leadId: 'legacy_lead_1', createdAt: '2026-12-16T10:00:00.000Z' },
    { leadId: 'legacy_lead_2', createdAt: '2026-12-16T10:00:00.000Z' }
  ];
  const legacyVisits = [
    { visitId: 'legacy_visit_1', leadId: 'legacy_lead_1', project: 'BARELA', scheduledAt: '2026-12-21T10:00:00.000Z', status: 'SCHEDULED', requestKey: 'legacy-key-0001', createdAt: '2026-12-16T10:00:00.000Z' },
    { visitId: 'legacy_visit_2', leadId: 'legacy_lead_2', project: 'KATANGI', scheduledAt: '2026-12-22T10:00:00.000Z', status: 'SCHEDULED', requestKey: 'legacy-key-0002', createdAt: '2026-12-16T10:00:00.000Z' }
  ];
  await assert.rejects(() => importStore.importLegacyIfEmpty(legacyLeads, legacyVisits), /simulated interruption/);
  assert.strictEqual(legacyDb.leads.length, 2);
  assert.strictEqual(legacyDb.visits.length, 1);
  const resumed = await importStore.importLegacyIfEmpty(legacyLeads, legacyVisits);
  assert.deepStrictEqual(resumed, { imported: true, leads: 0, visits: 1, reason: 'missing_records_imported' });
  assert.strictEqual(legacyDb.leads.length, 2);
  assert.strictEqual(legacyDb.visits.length, 2);
  assert.strictEqual(legacyDb.visits[0].request_key, 'legacy-key-0001');
  assert.strictEqual(legacyDb.visits[1].request_key, 'legacy-key-0002');
  const retry = await importStore.manageSiteVisit({
    action: 'SCHEDULE',
    leadId: 'legacy_lead_1',
    visit: { visitId: 'new-retry-visit', leadId: 'legacy_lead_1' },
    requestKey: 'legacy-key-0001'
  });
  assert.strictEqual(retry.duplicate, true);
  assert.strictEqual(retry.visit.visitId, 'legacy_visit_1');
  const alreadyImported = await importStore.importLegacyIfEmpty(legacyLeads, legacyVisits);
  assert.deepStrictEqual(alreadyImported, { imported: false, leads: 0, visits: 0, reason: 'already_imported' });
  assert.strictEqual(legacyDb.importComplete, true);
  const noReimportStore = new SupabaseLeadStore({ url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret', fetchImpl: async url => ({ ok: true, status: 200, text: async () => JSON.stringify(url.includes('legacy_import_state?select=source') ? [{ source: 'local_json_leads_visits' }] : []) }) });
  assert.deepStrictEqual(await noReimportStore.importLegacyIfEmpty(legacyLeads, legacyVisits), { imported: false, leads: 0, visits: 0, reason: 'already_imported' });
  const pagedRows = Array.from({ length: 5 }, (_, i) => ({ id: i + 1 }));
  const pagedStore = new SupabaseLeadStore({ url: 'https://example.supabase.co', serviceRoleKey: 'server-only-secret', fetchImpl: async url => { const parsed = new URL(url); const offset = Number(parsed.searchParams.get('offset') || 0); const limit = Number(parsed.searchParams.get('limit') || 500); return { ok: true, status: 200, text: async () => JSON.stringify(pagedRows.slice(offset, offset + limit)) }; } });
  assert.deepStrictEqual(await pagedStore.listAllRows('test_table?select=id', 2), pagedRows);

  const emptyStore = new SupabaseLeadStore({ url: '', serviceRoleKey: '', fetchImpl: fakeFetch });
  assert.strictEqual(emptyStore.configured, false);
  console.log('Supabase lead store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
