const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function createWhatsAppWebhookRouter() {
  const router = express.Router();
  const dataDir = path.join(__dirname, '..', 'data');
  const eventsFile = path.join(dataDir, 'whatsapp_webhook_events.json');

  function saveEvents(events) {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    let existing = [];
    try {
      existing = JSON.parse(fs.readFileSync(eventsFile, 'utf8'));
      if (!Array.isArray(existing)) existing = [];
    } catch (_) {
      existing = [];
    }
    const known = new Set(existing.map(x => x.messageId || (x.statusId ? `${x.statusId}:${x.status}` : null)).filter(Boolean));
    const fresh = events.filter(x => {
      const key = x.messageId || (x.statusId ? `${x.statusId}:${x.status}` : null);
      if (!key) return true;
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    if (fresh.length) fs.writeFileSync(eventsFile, JSON.stringify([...existing, ...fresh].slice(-5000), null, 2));
    return fresh.length;
  }

  router.get('/', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expected = String(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '');
    if (mode === 'subscribe' && expected && safeEqual(token, expected)) return res.status(200).send(String(challenge || ''));
    return res.sendStatus(403);
  });

  router.post('/', (req, res) => {
    const appSecret = String(process.env.WHATSAPP_APP_SECRET || '');
    if (!appSecret) return res.status(503).json({ error: 'WhatsApp webhook signature verification is not configured.' });

    const signature = String(req.get('x-hub-signature-256') || '');
    const rawBody = req.rawBody;
    if (!rawBody || !signature.startsWith('sha256=')) return res.sendStatus(401);
    const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    if (!safeEqual(signature, expected)) return res.sendStatus(401);

    const payload = req.body || {};
    if (payload.object !== 'whatsapp_business_account') return res.sendStatus(404);

    const receivedAt = new Date().toISOString();
    const events = [];
    for (const entry of (Array.isArray(payload.entry) ? payload.entry : [])) {
      for (const change of (Array.isArray(entry.changes) ? entry.changes : [])) {
        const value = change.value || {};
        for (const message of (Array.isArray(value.messages) ? value.messages : [])) {
          events.push({
            eventType: 'INBOUND_MESSAGE',
            wabaId: entry.id || null,
            phoneNumberId: value.metadata?.phone_number_id || null,
            from: message.from || null,
            messageId: message.id || null,
            timestamp: message.timestamp || null,
            messageType: message.type || null,
            text: message.text?.body || null,
            receivedAt
          });
        }
        for (const status of (Array.isArray(value.statuses) ? value.statuses : [])) {
          events.push({
            eventType: 'MESSAGE_STATUS',
            wabaId: entry.id || null,
            phoneNumberId: value.metadata?.phone_number_id || null,
            recipientId: status.recipient_id || null,
            statusId: status.id || null,
            status: status.status || null,
            timestamp: status.timestamp || null,
            receivedAt
          });
        }
      }
    }

    try {
      const saved = saveEvents(events);
      return res.status(200).json({ received: true, savedEvents: saved });
    } catch (error) {
      console.error('WhatsApp webhook event persistence failed:', error?.message || 'unknown error');
      return res.sendStatus(500);
    }
  });

  return router;
}

module.exports = { createWhatsAppWebhookRouter };
