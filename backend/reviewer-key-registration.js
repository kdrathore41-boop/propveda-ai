'use strict';

const { validateCanonicalReviewerText } = require('./reviewer-key-text');

const crypto = require('crypto');
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function buildReviewerKeyRegistrationPayload(input = {}) {
  return {
    schema: 'NARMADA_X_REVIEWER_KEY_REGISTRATION_V1',
    actorReviewerId: input.actorReviewerId,
    actorKeyId: input.actorKeyId,
    reviewerId: input.reviewerId,
    keyId: input.keyId,
    publicKeyPem: input.publicKeyPem,
    reason: input.reason,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    canRevokeKeys: input.canRevokeKeys === true,
    canRegisterKeys: input.canRegisterKeys === true,
    eventId: input.eventId,
    issuedAt: input.issuedAt
  };
}

function verifyReviewerKeyRegistration(input = {}, reviewerKeys = [], now = Date.now()) {
  try {
    const required = ['actorReviewerId', 'actorKeyId', 'reviewerId', 'keyId', 'publicKeyPem', 'reason', 'validFrom', 'validUntil', 'eventId', 'issuedAt', 'signature'];
    if (required.some(key => typeof input[key] !== 'string' || !input[key].trim())) return false;
    for (const key of ['actorReviewerId', 'actorKeyId', 'reviewerId', 'keyId']) validateCanonicalReviewerText(input[key], 120, key);
    validateCanonicalReviewerText(input.reason, 500, 'reason');
    validateCanonicalReviewerText(input.publicKeyPem, 4096, 'publicKeyPem', { allowPemTrailingNewline: true });
    if (input.publicKeyPem.includes('PRIVATE KEY')) return false;
    if (typeof input.canRevokeKeys !== 'boolean' || typeof input.canRegisterKeys !== 'boolean') return false;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.eventId)) return false;
    const issuedAt = Date.parse(input.issuedAt), validFrom = Date.parse(input.validFrom), validUntil = Date.parse(input.validUntil);
    if (![issuedAt, validFrom, validUntil].every(Number.isFinite)) return false;
    if ([input.issuedAt, input.validFrom, input.validUntil].some(value => new Date(Date.parse(value)).toISOString() !== value)) return false;
    if (Math.abs(now - issuedAt) > MAX_CLOCK_SKEW_MS || validFrom >= validUntil || validUntil <= now) return false;
    const actor = reviewerKeys.find(item => item && item.reviewerId === input.actorReviewerId &&
      item.keyId === input.actorKeyId && item.status === 'ACTIVE' && item.enabled === true &&
      item.canRegisterKeys === true && Date.parse(item.validFrom) <= now && Date.parse(item.validUntil) >= now);
    if (!actor || !actor.publicKeyPem) return false;
    // Registrar permission is owner-only; ordinary registrars cannot delegate it.
    if (input.canRegisterKeys === true) return false;
    // A registrar may grant revocation only when they hold that capability themselves.
    if (input.canRevokeKeys === true && actor.canRevokeKeys !== true) return false;
    const newPublicKey = crypto.createPublicKey(input.publicKeyPem);
    if (newPublicKey.asymmetricKeyType !== 'ed25519' || newPublicKey.type !== 'public') return false;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.signature)) return false;
    const signature = Buffer.from(input.signature, 'base64');
    if (!signature.length || signature.toString('base64') !== input.signature) return false;
    return crypto.verify(null, Buffer.from(JSON.stringify(buildReviewerKeyRegistrationPayload(input)), 'utf8'),
      crypto.createPublicKey(actor.publicKeyPem), signature) === true;
  } catch (_) { return false; }
}

module.exports = { buildReviewerKeyRegistrationPayload, verifyReviewerKeyRegistration, MAX_CLOCK_SKEW_MS };
