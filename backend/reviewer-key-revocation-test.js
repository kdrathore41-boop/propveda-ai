'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { buildReviewerKeyRevocationPayload, verifyReviewerKeyRevocation } = require('./reviewer-key-revocation');

const pair = crypto.generateKeyPairSync('ed25519');
const now = Date.now();
const input = {
  actorReviewerId: 'security-reviewer-1',
  actorKeyId: 'security-key-1',
  targetReviewerId: 'reviewer-2',
  targetKeyId: 'key-2',
  reason: 'KEY_COMPROMISE',
  eventId: '123e4567-e89b-42d3-a456-426614174000',
  issuedAt: new Date(now).toISOString()
};
const signature = crypto.sign(
  null,
  Buffer.from(JSON.stringify(buildReviewerKeyRevocationPayload(input))),
  pair.privateKey
).toString('base64');
const request = { ...input, signature };
const keys = [{
  reviewerId: input.actorReviewerId, keyId: input.actorKeyId,
  publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }),
  status: 'ACTIVE', enabled: true, canRevokeKeys: true,
  validFrom: new Date(now - 60000).toISOString(), validUntil: new Date(now + 60000).toISOString()
}];

assert.strictEqual(verifyReviewerKeyRevocation(request, keys, now), true);
assert.strictEqual(verifyReviewerKeyRevocation({ ...request, reason: 'OTHER' }, keys, now), false);
assert.strictEqual(verifyReviewerKeyRevocation({ ...request, targetKeyId: 'other-key' }, keys, now), false);
assert.strictEqual(verifyReviewerKeyRevocation({ ...request, eventId: 'not-a-uuid' }, keys, now), false);
assert.strictEqual(verifyReviewerKeyRevocation({ ...request, issuedAt: new Date(now - 6 * 60 * 1000).toISOString() }, keys, now), false);
assert.strictEqual(verifyReviewerKeyRevocation(request, [{ ...keys[0], canRevokeKeys: false }], now), false);
assert.strictEqual(verifyReviewerKeyRevocation(request, [{ ...keys[0], status: 'REVOKED' }], now), false);
assert.strictEqual(verifyReviewerKeyRevocation(request, [{ ...keys[0], validUntil: new Date(now - 1).toISOString() }], now), false);
assert.strictEqual(verifyReviewerKeyRevocation(request, [{ ...keys[0], validFrom: new Date(now + 1).toISOString() }], now), false);
const paddedReason = { ...input, reason: ' ' + input.reason };
const paddedSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRevocationPayload(paddedReason))), pair.privateKey).toString('base64');
assert.strictEqual(verifyReviewerKeyRevocation({ ...paddedReason, signature: paddedSignature }, keys, now), false);
const unicodeReason = { ...input, reason: 'é'.repeat(251) };
const unicodeSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRevocationPayload(unicodeReason))), pair.privateKey).toString('base64');
assert.strictEqual(verifyReviewerKeyRevocation({ ...unicodeReason, signature: unicodeSignature }, keys, now), false);
const uppercaseId = { ...input, eventId: input.eventId.toUpperCase() };
const uppercaseSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRevocationPayload(uppercaseId))), pair.privateKey).toString('base64');
assert.strictEqual(verifyReviewerKeyRevocation({ ...uppercaseId, signature: uppercaseSignature }, keys, now), false);
assert.strictEqual(verifyReviewerKeyRevocation({ ...request, signature: 'AAAA' }, keys, now), false);

console.log('Reviewer key revocation signature tests: PASS');
