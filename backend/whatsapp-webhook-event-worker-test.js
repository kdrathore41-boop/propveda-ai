'use strict';

const assert = require('node:assert/strict');
const { createWhatsAppWebhookEventWorker } = require('./whatsapp-webhook-event-worker');

(async () => {
  const calls = [];
  const events = [
    { dedupe_key: 'message:one', processing_claim_token: 'token-one', payload: { text: 'YES' } },
    { dedupe_key: 'message:two', processing_claim_token: 'token-two', payload: { text: 'NO' } }
  ];
  const worker = createWhatsAppWebhookEventWorker({
    batchSize: 200,
    leaseSeconds: 5,
    eventStore: {
      async claimWhatsAppWebhookEvents(options) {
        calls.push(['claim', options]);
        return events;
      },
      async finishWhatsAppWebhookEvent(key, outcome) {
        calls.push(['finish', key, outcome]);
        return true;
      }
    },
    async processEvent(event) {
      if (event.dedupe_key.endsWith('two')) throw new Error('temporary processor failure');
    }
  });
  const result = await worker.runBatch();
  assert.deepStrictEqual(result, { claimed: 2, processed: 1, retryableFailed: 1, acknowledgementFailed: 0 });
  assert.deepStrictEqual(calls[0], ['claim', { limit: 200, leaseSeconds: 5 }]);
  assert.deepStrictEqual(calls[1], ['finish', 'message:one', { claimToken: 'token-one', success: true }]);
  assert.deepStrictEqual(calls[2], ['finish', 'message:two', {
    claimToken: 'token-two', success: false, error: 'temporary processor failure'
  }]);

  const ackFailureWorker = createWhatsAppWebhookEventWorker({
    eventStore: {
      async claimWhatsAppWebhookEvents() { return [{ dedupe_key: 'message:three', processing_claim_token: 'token-three' }]; },
      async finishWhatsAppWebhookEvent() { throw new Error('db unavailable'); }
    },
    async processEvent() {}
  });
  assert.deepStrictEqual(await ackFailureWorker.runBatch(), {
    claimed: 1, processed: 0, retryableFailed: 0, acknowledgementFailed: 1
  });

  const missingTokenWorker = createWhatsAppWebhookEventWorker({
    eventStore: {
      async claimWhatsAppWebhookEvents() { return [{ dedupe_key: 'message:no-token' }]; },
      async finishWhatsAppWebhookEvent() { throw new Error('must not acknowledge without token'); }
    }, async processEvent() {}
  });
  assert.deepStrictEqual(await missingTokenWorker.runBatch(), {
    claimed: 1, processed: 0, retryableFailed: 0, acknowledgementFailed: 1
  });
  assert.throws(() => createWhatsAppWebhookEventWorker({}), /durable WhatsApp event store/);
  console.log('WhatsApp webhook event worker tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
