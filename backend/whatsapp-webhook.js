const express = require('express');
const crypto = require('crypto');
const { initialIntake, advanceWhatsAppLeadIntake } = require('./whatsapp-lead-intake');
const { createWhatsAppWebhookEventWorker } = require('./whatsapp-webhook-event-worker');

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function stableDedupeKey(kind, id, status, fallback) {
  if (id) return kind === 'status' ? `status:${id}:${status || 'unknown'}` : `message:${id}`;
  return kind + ':' + crypto.createHash('sha256').update(JSON.stringify(fallback)).digest('hex');
}

function extractWhatsAppEvents(payload, receivedAt = new Date().toISOString()) {
  const events = [];
  for (const entry of (Array.isArray(payload.entry) ? payload.entry : [])) {
    for (const change of (Array.isArray(entry.changes) ? entry.changes : [])) {
      const value = change.value || {};
      for (const message of (Array.isArray(value.messages) ? value.messages : [])) {
        const event = {
          eventType: 'INBOUND_MESSAGE',
          wabaId: entry.id || null,
          phoneNumberId: value.metadata?.phone_number_id || null,
          from: message.from || null,
          messageId: message.id || null,
          timestamp: message.timestamp || null,
          messageType: message.type || null,
          text: message.text?.body || null,
          receivedAt
        };
        event.dedupeKey = stableDedupeKey('message', event.messageId, null, event);
        events.push(event);
      }
      for (const status of (Array.isArray(value.statuses) ? value.statuses : [])) {
        const event = {
          eventType: 'MESSAGE_STATUS',
          wabaId: entry.id || null,
          phoneNumberId: value.metadata?.phone_number_id || null,
          recipientId: status.recipient_id || null,
          statusId: status.id || null,
          status: status.status || null,
          timestamp: status.timestamp || null,
          receivedAt
        };
        event.dedupeKey = stableDedupeKey('status', event.statusId, event.status, event);
        events.push(event);
      }
    }
  }
  return events;
}

async function sendWhatsAppText(to, body) {
  const required = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_API_VERSION'];
  if (required.some(key => !String(process.env[key] || '').trim())) return { status: 'NOT_CONFIGURED' };
  const url = 'https://graph.facebook.com/' + process.env.WHATSAPP_API_VERSION + '/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages';
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.WHATSAPP_ACCESS_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: String(body || '').slice(0, 4000) } }),
      signal: AbortSignal.timeout(8000)
    });
    const payload = await response.json().catch(() => ({}));
    return response.ok ? { status: 'SENT', messageId: payload?.messages?.[0]?.id || null } : { status: 'FAILED', code: String(payload?.error?.code || response.status).slice(0, 40) };
  } catch (error) {
    return { status: 'FAILED', code: error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR' };
  }
}

function isConsentPrompt(message) {
  return String(message || '').includes('property enquiry शुरू करने के लिए आपकी सहमति चाहिए');
}

function createWhatsAppWebhookRouter({ eventStore, onLeadReady, onOptOut } = {}) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expected = String(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '');
    if (mode === 'subscribe' && expected && safeEqual(token, expected)) return res.status(200).send(String(challenge || ''));
    return res.sendStatus(403);
  });

  router.post('/', async (req, res) => {
    console.log('[WhatsApp webhook] POST received', {
      path: req.originalUrl,
      hasSignature: Boolean(req.get('x-hub-signature-256')),
      rawBodyBytes: Buffer.isBuffer(req.rawBody) ? req.rawBody.length : 0
    });
    const appSecret = String(process.env.WHATSAPP_APP_SECRET || '');
    if (!appSecret) {
      console.error('[WhatsApp webhook] Rejected: WHATSAPP_APP_SECRET is missing.');
      return res.status(503).json({ error: 'WhatsApp webhook signature verification is not configured.' });
    }

    const signature = String(req.get('x-hub-signature-256') || '');
    const rawBody = req.rawBody;
    if (!rawBody || !signature.startsWith('sha256=')) {
      console.error('[WhatsApp webhook] Rejected: raw body or sha256 signature header is missing.');
      return res.sendStatus(401);
    }
    const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    if (!safeEqual(signature, expected)) {
      console.error('[WhatsApp webhook] Rejected: signature mismatch.');
      return res.sendStatus(401);
    }

    const payload = req.body || {};
    if (payload.object !== 'whatsapp_business_account') {
      console.error('[WhatsApp webhook] Rejected: unexpected payload object.', { object: payload.object || null });
      return res.sendStatus(404);
    }
    if (!eventStore || !eventStore.configured || typeof eventStore.saveWhatsAppEvents !== 'function') {
      console.error('[WhatsApp webhook] Rejected: durable event storage is not configured.');
      return res.status(503).json({ error: 'Durable WhatsApp event storage is not configured.' });
    }

    try {
      const events = extractWhatsAppEvents(payload);
      const saved = await eventStore.saveWhatsAppEvents(events);
      if (typeof eventStore.claimWhatsAppWebhookEvents !== 'function' ||
          typeof eventStore.finishWhatsAppWebhookEvent !== 'function') {
        throw new Error('Durable WhatsApp event lifecycle RPC methods are unavailable.');
      }

      const processEvent = async row => {
        const event = row && row.payload;
        if (!event || event.eventType !== 'INBOUND_MESSAGE' || !event.from) return;
        if (typeof eventStore.getWhatsAppLeadIntake !== 'function' || typeof eventStore.saveWhatsAppLeadIntake !== 'function') {
          throw new Error('WhatsApp intake storage methods are unavailable.');
        }
        let intake = await eventStore.getWhatsAppLeadIntake(event.from);
        if (!intake) {
          intake = initialIntake(event.from, event.receivedAt);
          intake.lastMessageId = event.messageId || null;
          intake.lastMessageAt = event.receivedAt;
          await eventStore.saveWhatsAppLeadIntake(intake);
          const prompt = 'PropVeda पर property enquiry शुरू करने के लिए आपकी सहमति चाहिए। क्या हमारी टीम इस enquiry के संबंध में आपसे संपर्क कर सकती है? सहमति के लिए YES लिखें; मना करने के लिए NO।';
          const autoConsentPromptEnabled = String(process.env.WHATSAPP_AUTO_CONSENT_PROMPT || '').trim().toLowerCase() === 'true';
          if (autoConsentPromptEnabled) {
            const firstDelivery = await sendWhatsAppText(event.from, prompt);
            if (firstDelivery.status === 'SENT') intake.consentPromptSentAt = new Date().toISOString();
            else console.warn('[WhatsApp webhook] Consent prompt not sent:', firstDelivery.status, firstDelivery.code || '');
          } else {
            console.log('[WhatsApp webhook] Automatic consent prompt skipped; WHATSAPP_AUTO_CONSENT_PROMPT is not true.');
          }
          await eventStore.saveWhatsAppLeadIntake(intake);
          return;
        }
        const duplicate = Boolean(event.messageId && intake.lastMessageId === event.messageId);
        let result;
        if (duplicate) {
          result = { intake, reply: intake.state === 'AWAITING_CONSENT' && !intake.consentPromptSentAt ? 'PropVeda पर property enquiry शुरू करने के लिए आपकी सहमति चाहिए। क्या हमारी टीम इस enquiry के संबंध में आपसे संपर्क कर सकती है? सहमति के लिए YES लिखें; मना करने के लिए NO।' : null, ready: intake.state === 'COMPLETED' && !intake.leadPersisted };
        } else {
          result = advanceWhatsAppLeadIntake(intake, event.messageType === 'text' ? event.text : '', event.receivedAt);
          intake = result.intake;
          intake.lastMessageId = event.messageId || null;
          intake.lastMessageAt = event.receivedAt;
        }
        if (intake.state === 'OPTED_OUT' && intake.consentGrantedAt && typeof onOptOut === 'function') {
          await onOptOut(intake);
        }
        if (result.ready && !intake.leadPersisted && typeof onLeadReady === 'function') {
          if (!intake.leadId) intake.leadId = 'wa_' + crypto.createHash('sha256').update(String(event.from)).digest('hex').slice(0, 20) + '_' + Date.now();
          await eventStore.saveWhatsAppLeadIntake(intake);
          await onLeadReady(intake);
          intake.leadPersisted = true;
        }
        await eventStore.saveWhatsAppLeadIntake(intake);
        if (result.reply && event.messageType === 'text') {
          const autoConsentPromptEnabled = String(process.env.WHATSAPP_AUTO_CONSENT_PROMPT || '').trim().toLowerCase() === 'true';
          if (isConsentPrompt(result.reply) && !autoConsentPromptEnabled) {
            console.log('[WhatsApp webhook] Automatic consent reply skipped; WHATSAPP_AUTO_CONSENT_PROMPT is not true.');
          } else {
            const delivery = await sendWhatsAppText(event.from, result.reply);
            if (delivery.status === 'SENT' && intake.state === 'AWAITING_CONSENT') intake.consentPromptSentAt = new Date().toISOString();
            if (delivery.status !== 'SENT') console.warn('[WhatsApp webhook] Customer reply not sent:', delivery.status, delivery.code || '');
          }
          await eventStore.saveWhatsAppLeadIntake(intake);
        } else if (event.messageType !== 'text') {
          const delivery = await sendWhatsAppText(event.from, 'कृपया अपनी enquiry के लिए टेक्स्ट में जवाब दें।');
          if (delivery.status !== 'SENT') console.warn('[WhatsApp webhook] Text-only prompt not sent:', delivery.status, delivery.code || '');
        }
      };

      const worker = createWhatsAppWebhookEventWorker({ eventStore, processEvent, batchSize: 50, leaseSeconds: 90 });
      const workerResult = await worker.runBatch();
      const intakeMessages = workerResult.processed + workerResult.retryableFailed;
      console.log('[WhatsApp webhook] Durable processing batch', {
        entryCount: Array.isArray(payload.entry) ? payload.entry.length : 0,
        receivedEvents: events.length,
        insertedEvents: Array.isArray(saved) ? saved.length : Number(saved || 0),
        ...workerResult
      });
      return res.status(200).json({ received: true, eventCount: events.length, savedEvents: Array.isArray(saved) ? saved.length : Number(saved || 0), ...workerResult });
    } catch (error) {
      console.error('WhatsApp webhook event persistence failed:', error?.message || 'unknown error');
      return res.sendStatus(500);
    }
  });

  return router;
}

module.exports = { createWhatsAppWebhookRouter, extractWhatsAppEvents };
