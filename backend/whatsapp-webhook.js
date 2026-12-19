const express = require('express');
const crypto = require('crypto');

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

function createWhatsAppWebhookRouter({ eventStore } = {}) {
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
      console.log('[WhatsApp webhook] Processed', { entryCount: Array.isArray(payload.entry) ? payload.entry.length : 0, eventCount: events.length, savedEvents: saved });
      return res.status(200).json({ received: true, eventCount: events.length, savedEvents: saved });
    } catch (error) {
      console.error('WhatsApp webhook event persistence failed:', error?.message || 'unknown error');
      return res.sendStatus(500);
    }
  });

  return router;
}

module.exports = { createWhatsAppWebhookRouter, extractWhatsAppEvents };
