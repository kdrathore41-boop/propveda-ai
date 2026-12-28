'use strict';

const { validateCanonicalReviewerText } = require('./reviewer-key-text');

const crypto = require('crypto');
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function buildReviewerKeyRotationPayload(input = {}) {
  return {
    schema: 'NARMADA_X_REVIEWER_KEY_ROTATION_V1',
    actorReviewerId: input.actorReviewerId,
    actorKeyId: input.actorKeyId,
    reviewerId: input.reviewerId,
    oldKeyId: input.oldKeyId,
    newKeyId: input.newKeyId,
    newPublicKeyPem: input.newPublicKeyPem,
    reason: input.reason,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    canRevokeKeys: input.canRevokeKeys === true,
    registrationEventId: input.registrationEventId,
    retirementEventId: input.retirementEventId,
    issuedAt: input.issuedAt
  };
}

function verifyReviewerKeyRotation(input = {}, reviewerKeys = [], now = Date.now()) {
  try {
    const required = ['actorReviewerId', 'actorKeyId', 'reviewerId', 'oldKeyId', 'newKeyId', 'newPublicKeyPem', 'reason', 'validFrom', 'validUntil', 'registrationEventId', 'retirementEventId', 'issuedAt', 'signature'];
    if (required.some(key => typeof input[key] !== 'string' || !input[key].trim())) return false;
    for (const key of ['actorReviewerId', 'actorKeyId', 'reviewerId', 'oldKeyId', 'newKeyId']) validateCanonicalReviewerText(input[key], 120, key);
    validateCanonicalReviewerText(input.reason, 500, 'reason');
    validateCanonicalReviewerText(input.newPublicKeyPem, 4096, 'newPublicKeyPem', { allowPemTrailingNewline: true });
    if (input.oldKeyId === input.newKeyId || input.newPublicKeyPem.includes('PRIVATE KEY')) return false;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    if (!uuid.test(input.registrationEventId) || !uuid.test(input.retirementEventId) || input.registrationEventId === input.retirementEventId) return false;
    if (typeof input.canRevokeKeys !== 'boolean') return false;

    const issuedAt = Date.parse(input.issuedAt);
    const validFrom = Date.parse(input.validFrom);
    const validUntil = Date.parse(input.validUntil);
    if (![issuedAt, validFrom, validUntil].every(Number.isFinite)) return false;
    if ([input.issuedAt, input.validFrom, input.validUntil].some(value => new Date(Date.parse(value)).toISOString() !== value)) return false;
    if (Math.abs(now - issuedAt) > MAX_CLOCK_SKEW_MS || validFrom > now || validUntil <= now || validFrom >= validUntil) return false;

    const actor = reviewerKeys.find(item => item && item.reviewerId === input.actorReviewerId &&
      item.keyId === input.actorKeyId && item.status === 'ACTIVE' && item.enabled === true &&
      item.canRegisterKeys === true && Date.parse(item.validFrom) <= now && Date.parse(item.validUntil) >= now);
    if (!actor || !actor.publicKeyPem) return false;

    const oldKey = reviewerKeys.find(item => item && item.reviewerId === input.reviewerId &&
      item.keyId === input.oldKeyId && item.status === 'ACTIVE' && item.enabled === true &&
      Date.parse(item.validFrom) <= now && Date.parse(item.validUntil) >= now);
    if (!oldKey || input.canRevokeKeys !== (oldKey.canRevokeKeys === true)) return false;
    if (reviewerKeys.some(item => item && item.reviewerId === input.reviewerId && item.keyId === input.newKeyId)) return false;

    const newKey = crypto.createPublicKey(input.newPublicKeyPem);
    if (newKey.asymmetricKeyType !== 'ed25519' || newKey.type !== 'public') return false;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.signature)) return false;
    const signature = Buffer.from(input.signature, 'base64');
    if (!signature.length || signature.toString('base64') !== input.signature) return false;
    return crypto.verify(null, Buffer.from(JSON.stringify(buildReviewerKeyRotationPayload(input)), 'utf8'),
      crypto.createPublicKey(actor.publicKeyPem), signature) === true;
  } catch (_) { return false; }
}

module.exports = { buildReviewerKeyRotationPayload, verifyReviewerKeyRotation, MAX_CLOCK_SKEW_MS };
