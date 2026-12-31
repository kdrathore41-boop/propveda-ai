'use strict';

function createWhatsAppWebhookEventWorker({ eventStore, processEvent, batchSize = 20, leaseSeconds = 90 } = {}) {
  if (!eventStore || typeof eventStore.claimWhatsAppWebhookEvents !== 'function' ||
      typeof eventStore.finishWhatsAppWebhookEvent !== 'function') {
    throw new TypeError('A durable WhatsApp event store with claim and finish methods is required.');
  }
  if (typeof processEvent !== 'function') throw new TypeError('A WhatsApp event processor is required.');

  async function runBatch() {
    const events = await eventStore.claimWhatsAppWebhookEvents({ limit: batchSize, leaseSeconds });
    const result = { claimed: events.length, processed: 0, retryableFailed: 0, acknowledgementFailed: 0 };
    for (const event of events) {
      if (!event || typeof event.dedupe_key !== 'string' || !event.dedupe_key.trim() ||
          typeof event.processing_claim_token !== 'string' || !event.processing_claim_token.trim()) {
        // Never run side effects for a claim that cannot be safely fenced.
        result.acknowledgementFailed += 1;
        continue;
      }
      try {
        await processEvent(event);
        const acknowledged = await eventStore.finishWhatsAppWebhookEvent(event.dedupe_key, { claimToken: event.processing_claim_token, success: true });
        if (acknowledged) result.processed += 1;
        else result.acknowledgementFailed += 1;
      } catch (error) {
        try {
          const acknowledged = await eventStore.finishWhatsAppWebhookEvent(event.dedupe_key, {
            claimToken: event.processing_claim_token,
            success: false,
            error: error?.message || 'event processing failed'
          });
          if (acknowledged) result.retryableFailed += 1;
          else result.acknowledgementFailed += 1;
        } catch (_) {
          result.acknowledgementFailed += 1;
        }
      }
    }
    return result;
  }

  return Object.freeze({ runBatch });
}

module.exports = { createWhatsAppWebhookEventWorker };
