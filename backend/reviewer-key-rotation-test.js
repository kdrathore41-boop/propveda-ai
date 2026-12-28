'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { buildReviewerKeyRotationPayload, verifyReviewerKeyRotation } = require('./reviewer-key-rotation');

const pair = crypto.generateKeyPairSync('ed25519');
const oldPair = crypto.generateKeyPairSync('ed25519');
const newPair = crypto.generateKeyPairSync('ed25519');
const pem = key => key.publicKey.export({ type: 'spki', format: 'pem' });
const now = Date.now();
const iso = n => new Date(n).toISOString();
const actor = { reviewerId: 'registrar', keyId: 'registrar-key', publicKeyPem: pem(pair), status: 'ACTIVE', enabled: true, canRegisterKeys: true, validFrom: iso(now - 60000), validUntil: iso(now + 86400000) };
const oldKey = { reviewerId: 'reviewer-2', keyId: 'old-key', publicKeyPem: pem(oldPair), status: 'ACTIVE', enabled: true, validFrom: iso(now - 86400000), validUntil: iso(now + 86400000) };
const input = { actorReviewerId: actor.reviewerId, actorKeyId: actor.keyId, reviewerId: oldKey.reviewerId, oldKeyId: oldKey.keyId, newKeyId: 'new-key', newPublicKeyPem: pem(newPair), reason: 'SCHEDULED_KEY_ROTATION', validFrom: iso(now - 1000), validUntil: iso(now + 86400000), canRevokeKeys: false, registrationEventId: '123e4567-e89b-42d3-a456-426614174001', retirementEventId: '123e4567-e89b-42d3-a456-426614174002', issuedAt: iso(now) };
const sign = value => crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRotationPayload(value))), pair.privateKey).toString('base64');
const signed = { ...input, signature: sign(input) };

assert.strictEqual(verifyReviewerKeyRotation(signed, [actor, oldKey], now), true);
assert.strictEqual(verifyReviewerKeyRotation(signed, [{ ...actor, canRegisterKeys: false }, oldKey], now), false);
assert.strictEqual(verifyReviewerKeyRotation(signed, [actor, { ...oldKey, status: 'REVOKED', enabled: false }], now), false);
assert.strictEqual(verifyReviewerKeyRotation({ ...signed, newKeyId: 'tampered' }, [actor, oldKey], now), false);
assert.strictEqual(verifyReviewerKeyRotation({ ...signed, retirementEventId: input.registrationEventId }, [actor, oldKey], now), false);
assert.strictEqual(verifyReviewerKeyRotation({ ...signed, validFrom: iso(now + 60000) }, [actor, oldKey], now), false);
assert.strictEqual(verifyReviewerKeyRotation({ ...signed, newPublicKeyPem: 'not-a-key' }, [actor, oldKey], now), false);
const paddedRotationPem = { ...input, newPublicKeyPem: ' ' + input.newPublicKeyPem };
assert.strictEqual(verifyReviewerKeyRotation({ ...paddedRotationPem, signature: sign(paddedRotationPem) }, [actor, oldKey], now), false);
assert.strictEqual(verifyReviewerKeyRotation({ ...signed, reason: ' ' + input.reason }, [actor, oldKey], now), false);
const oversizedRotationReason = { ...input, reason: 'é'.repeat(251) };
assert.strictEqual(verifyReviewerKeyRotation({ ...oversizedRotationReason, signature: sign(oversizedRotationReason) }, [actor, oldKey], now), false);
const uppercaseRotationEvent = { ...input, registrationEventId: input.registrationEventId.toUpperCase() };
assert.strictEqual(verifyReviewerKeyRotation({ ...uppercaseRotationEvent, signature: sign(uppercaseRotationEvent) }, [actor, oldKey], now), false);
console.log('Reviewer key rotation signature tests: PASS');
