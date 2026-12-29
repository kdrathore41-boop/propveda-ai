'use strict';

const assert = require('assert');
const crypto = require('crypto');
const {
  buildReviewerKeyRegistrationPayload,
  verifyReviewerKeyRegistration
} = require('./reviewer-key-registration');

const actorPair = crypto.generateKeyPairSync('ed25519');
const newPair = crypto.generateKeyPairSync('ed25519');
const pem = pair => pair.publicKey.export({ type: 'spki', format: 'pem' });
const now = Date.now();
const iso = value => new Date(value).toISOString();
const actor = {
  reviewerId: 'security-reviewer',
  keyId: 'security-key',
  publicKeyPem: pem(actorPair),
  status: 'ACTIVE',
  enabled: true,
  canRegisterKeys: true,
  validFrom: iso(now - 60000),
  validUntil: iso(now + 86400000)
};
const input = {
  actorReviewerId: actor.reviewerId,
  actorKeyId: actor.keyId,
  reviewerId: 'reviewer-02',
  keyId: 'reviewer-02-key-01',
  publicKeyPem: pem(newPair),
  validFrom: iso(now - 1000),
  validUntil: iso(now + 86400000),
  canRevokeKeys: false,
  canRegisterKeys: false,
  reason: 'APPROVED_REVIEWER_ONBOARDING',
  eventId: '123e4567-e89b-42d3-a456-426614174000',
  issuedAt: iso(now)
};
const sign = value => crypto.sign(
  null,
  Buffer.from(JSON.stringify(buildReviewerKeyRegistrationPayload(value))),
  actorPair.privateKey
).toString('base64');
const signed = { ...input, signature: sign(input) };

assert.strictEqual(verifyReviewerKeyRegistration(signed, [actor], now), true);
const revokeGrant = { ...input, canRevokeKeys: true };
assert.strictEqual(verifyReviewerKeyRegistration({ ...revokeGrant, signature: sign(revokeGrant) }, [actor], now), false);
const revokeCapableActor = { ...actor, canRevokeKeys: true };
assert.strictEqual(verifyReviewerKeyRegistration({ ...revokeGrant, signature: sign(revokeGrant) }, [revokeCapableActor], now), true);
const registrarGrant = { ...input, canRegisterKeys: true };
assert.strictEqual(verifyReviewerKeyRegistration({ ...registrarGrant, signature: sign(registrarGrant) }, [{ ...actor, canRevokeKeys: true }], now), false);
assert.strictEqual(verifyReviewerKeyRegistration(signed, [{ ...actor, canRegisterKeys: false }], now), false);
assert.strictEqual(verifyReviewerKeyRegistration(signed, [{ ...actor, canRegisterKeys: false }], now), false);
assert.strictEqual(verifyReviewerKeyRegistration(signed, [{ ...actor, status: 'REVOKED', enabled: false }], now), false);
assert.strictEqual(verifyReviewerKeyRegistration({ ...signed, keyId: 'tampered' }, [actor], now), false);
assert.strictEqual(verifyReviewerKeyRegistration({ ...signed, canRegisterKeys: false }, [actor], now), false);
const staleInput = { ...input, issuedAt: iso(now - 10 * 60 * 1000) };
assert.strictEqual(verifyReviewerKeyRegistration({ ...staleInput, signature: sign(staleInput) }, [actor], now), false);
assert.strictEqual(verifyReviewerKeyRegistration({ ...signed, publicKeyPem: 'not-a-key' }, [actor], now), false);
const paddedPem = { ...input, publicKeyPem: ' ' + input.publicKeyPem };
assert.strictEqual(verifyReviewerKeyRegistration({ ...paddedPem, signature: sign(paddedPem) }, [actor], now), false);
const privatePair = crypto.generateKeyPairSync('ed25519');
const privatePem = privatePair.privateKey.export({ type: 'pkcs8', format: 'pem' });
assert.strictEqual(verifyReviewerKeyRegistration({ ...signed, publicKeyPem: privatePem }, [actor], now), false);
assert.strictEqual(verifyReviewerKeyRegistration({ ...signed, validUntil: iso(now - 1) }, [actor], now), false);
assert.strictEqual(verifyReviewerKeyRegistration({ ...signed, reason: ' ' + input.reason }, [actor], now), false);
const oversizedReason = { ...input, reason: 'é'.repeat(251) };
assert.strictEqual(verifyReviewerKeyRegistration({ ...oversizedReason, signature: sign(oversizedReason) }, [actor], now), false);
const nonNfcReason = { ...input, reason: 'é' };
assert.strictEqual(verifyReviewerKeyRegistration({ ...nonNfcReason, signature: sign(nonNfcReason) }, [actor], now), false);
const uppercaseEvent = { ...input, eventId: input.eventId.toUpperCase() };
assert.strictEqual(verifyReviewerKeyRegistration({ ...uppercaseEvent, signature: sign(uppercaseEvent) }, [actor], now), false);
console.log('Reviewer key registration signature tests: PASS');
