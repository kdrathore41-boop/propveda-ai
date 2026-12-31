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
  if (url.includes('whatsapp_webhook_events?on_conflict=dedupe_key')) payload = JSON.parse(options.body).map(row => ({ dedupe_key: row.dedupe_key }));
  if (url.includes('rpc/claim_whatsapp_webhook_events')) payload = [{
    dedupe_key: 'message:wamid.pending', event_type: 'INBOUND_MESSAGE',
    sender_id: '919999999999', payload: { text: 'YES' }, processing_status: 'PROCESSING', processing_claim_token: 'claim-uuid'
  }];
  if (url.includes('rpc/finish_whatsapp_webhook_event')) payload = true;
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

  const claimed = await eventStore.claimWhatsAppWebhookEvents({ limit: 200, leaseSeconds: 5 });
  assert.strictEqual(claimed[0].dedupe_key, 'message:wamid.pending');
  const claimRequest = calls[calls.length - 1];
  assert(claimRequest.url.endsWith('/rpc/claim_whatsapp_webhook_events'));
  assert.deepStrictEqual(JSON.parse(claimRequest.options.body), { p_limit: 100, p_lease_seconds: 15 });
  assert.strictEqual(await eventStore.finishWhatsAppWebhookEvent('message:wamid.pending', {
    claimToken: 'claim-uuid', success: false, error: 'temporary failure'
  }), true);
  const finishRequest = calls[calls.length - 1];
  assert(finishRequest.url.endsWith('/rpc/finish_whatsapp_webhook_event'));
  assert.deepStrictEqual(JSON.parse(finishRequest.options.body), {
    p_dedupe_key: 'message:wamid.pending', p_claim_token: 'claim-uuid', p_success: false, p_error: 'temporary failure'
  });

  await assert.rejects(() => eventStore.finishWhatsAppWebhookEvent('message:no-token', { success: true }), /claim token/);

  const emptyStore = new SupabaseLeadStore({ url: '', serviceRoleKey: '', fetchImpl: fakeFetch });
  assert.strictEqual(emptyStore.configured, false);
  console.log('Supabase lead store tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
