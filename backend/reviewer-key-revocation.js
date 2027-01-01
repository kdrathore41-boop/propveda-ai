'use strict';

const { validateCanonicalReviewerText } = require('./reviewer-key-text');

const crypto = require('crypto');

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function buildReviewerKeyRevocationPayload(input = {}) {
  return {
    schema: 'NARMADA_X_REVIEWER_KEY_REVOCATION_V1',
    actorReviewerId: input.actorReviewerId,
    actorKeyId: input.actorKeyId,
    targetReviewerId: input.targetReviewerId,
    targetKeyId: input.targetKeyId,
    reason: input.reason,
    eventId: input.eventId,
    issuedAt: input.issuedAt
  };
}

function verifyReviewerKeyRevocation(input = {}, reviewerKeys = [], now = Date.now()) {
  try {
    const required = ['actorReviewerId', 'actorKeyId', 'targetReviewerId', 'targetKeyId', 'reason', 'eventId', 'issuedAt', 'signature'];
    if (required.some(key => typeof input[key] !== 'string' || !input[key].trim())) return false;
    for (const key of ['actorReviewerId', 'actorKeyId', 'targetReviewerId', 'targetKeyId']) validateCanonicalReviewerText(input[key], 120, key);
    validateCanonicalReviewerText(input.reason, 500, 'reason');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.eventId)) return false;

    const issuedAt = Date.parse(input.issuedAt);
    if (!Number.isFinite(issuedAt) || new Date(issuedAt).toISOString() !== input.issuedAt ||
        Math.abs(now - issuedAt) > MAX_CLOCK_SKEW_MS) return false;

    const key = reviewerKeys.find(item =>
      item && item.reviewerId === input.actorReviewerId &&
      item.keyId === input.actorKeyId && item.status === 'ACTIVE' &&
      item.enabled === true && item.canRevokeKeys === true &&
      Number.isFinite(Date.parse(item.validFrom)) && Date.parse(item.validFrom) <= now &&
      Number.isFinite(Date.parse(item.validUntil)) && Date.parse(item.validUntil) >= now
    );
    if (!key || !key.publicKeyPem) return false;

    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.signature)) return false;
    const signature = Buffer.from(input.signature, 'base64');
    if (!signature.length || signature.toString('base64') !== input.signature) return false;

    const payload = buildReviewerKeyRevocationPayload(input);
    return crypto.verify(
      null,
      Buffer.from(JSON.stringify(payload), 'utf8'),
      crypto.createPublicKey(key.publicKeyPem),
      signature
    ) === true;
  } catch (_) {
    return false;
  }
}

module.exports = { buildReviewerKeyRevocationPayload, verifyReviewerKeyRevocation, MAX_CLOCK_SKEW_MS };
