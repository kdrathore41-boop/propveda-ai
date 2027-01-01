'use strict';

const assert = require('assert');
const crypto = require('crypto');
const express = require('express');
const { createReviewerKeyAdminRouter } = require('./reviewer-key-admin-routes');
const { buildReviewerKeyRevocationPayload } = require('./reviewer-key-revocation');
const { buildReviewerKeyRegistrationPayload } = require('./reviewer-key-registration');
const { buildReviewerKeyRotationPayload } = require('./reviewer-key-rotation');

(async () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const eventId = '123e4567-e89b-42d3-a456-426614174000';
  const actor = {
    actorReviewerId: 'security-reviewer-1',
    actorKeyId: 'security-key-1',
    reason: 'KEY_COMPROMISE',
    eventId,
    issuedAt: new Date().toISOString()
  };
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' });
  let revokeCalls = 0;
  let registerCalls = 0;
  let grantedRegisterCapability = null;
  let rotateCalls = 0;
  let canRevokeKeys = true;
  let actorStatus = 'ACTIVE';
  const keyStore = {
    listReviewerKeys: async () => [{
      reviewerId: actor.actorReviewerId, keyId: actor.actorKeyId,
      publicKeyPem, status: actorStatus, enabled: actorStatus === 'ACTIVE', canRevokeKeys, canRegisterKeys: actorStatus === 'ACTIVE', validFrom: new Date(Date.now() - 60000).toISOString(), validUntil: new Date(Date.now() + 86400000).toISOString()
    }],
    registerReviewerKey: async input => { registerCalls++; grantedRegisterCapability = input.canRegisterKeys; return { status: 'REGISTERED', event_id: input.eventId, reviewer_id: input.reviewerId, key_id: input.keyId, valid_from: input.validFrom, valid_until: input.validUntil }; },
    rotateReviewerKey: async input => { rotateCalls++; return { status: 'ROTATED', reviewer_id: input.reviewerId, old_key_id: input.oldKeyId, new_key_id: input.newKeyId, registration_event_id: input.registrationEventId, retirement_event_id: input.retirementEventId }; },
    revokeReviewerKey: async input => {
      revokeCalls++;
      assert.strictEqual(input.actorKeyId, actor.actorKeyId);
      assert.strictEqual(input.revokedBy, actor.actorReviewerId);
      return {
        status: 'REVOKED', event_id: input.eventId,
        reviewer_id: input.reviewerId, key_id: input.keyId,
        revoked_at: new Date().toISOString()
      };
    }
  };
  const app = express();
  app.use(express.json());
  app.use('/reviewer-keys', createReviewerKeyAdminRouter({ keyStore }));
  const server = app.listen(0);
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const registrationPayload = { actorReviewerId: actor.actorReviewerId, actorKeyId: actor.actorKeyId, reviewerId: 'new-reviewer', keyId: 'new-reviewer-key-1', publicKeyPem: crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }), reason: 'APPROVED_REVIEWER_ONBOARDING', validFrom: new Date(Date.now() - 1000).toISOString(), validUntil: new Date(Date.now() + 86400000).toISOString(), canRevokeKeys: false, canRegisterKeys: false, eventId: '123e4567-e89b-42d3-a456-426614174001', issuedAt: new Date().toISOString() };
    const registrationSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRegistrationPayload(registrationPayload))), pair.privateKey).toString('base64');
    const registrationResponse = await fetch(base + '/reviewer-keys/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...registrationPayload, signature: registrationSignature }) });
    assert.strictEqual(registrationResponse.status, 201);
    assert.strictEqual((await registrationResponse.json()).status, 'REGISTERED');
    assert.strictEqual(registerCalls, 1);
    assert.strictEqual(grantedRegisterCapability, false);
    const registrarEscalationPayload = { ...registrationPayload, keyId: 'registrar-escalation-key', canRegisterKeys: true, eventId: '123e4567-e89b-42d3-a456-426614174004' };
    const registrarEscalationSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRegistrationPayload(registrarEscalationPayload))), pair.privateKey).toString('base64');
    const registrarEscalation = await fetch(base + '/reviewer-keys/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...registrarEscalationPayload, signature: registrarEscalationSignature }) });
    assert.strictEqual(registrarEscalation.status, 401);
    assert.strictEqual(registerCalls, 1);
    canRevokeKeys = false;
    const revokeEscalationPayload = { ...registrationPayload, keyId: 'revoke-escalation-key', canRevokeKeys: true, eventId: '123e4567-e89b-42d3-a456-426614174005' };
    const revokeEscalationSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRegistrationPayload(revokeEscalationPayload))), pair.privateKey).toString('base64');
    const revokeEscalation = await fetch(base + '/reviewer-keys/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...revokeEscalationPayload, signature: revokeEscalationSignature }) });
    assert.strictEqual(revokeEscalation.status, 401);
    assert.strictEqual(registerCalls, 1);
    canRevokeKeys = true;
    const rejectedRegistration = await fetch(base + '/reviewer-keys/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...registrationPayload, keyId: 'tampered-key', signature: registrationSignature }) });
    assert.strictEqual(rejectedRegistration.status, 401);
    assert.strictEqual(registerCalls, 1);
    const rotationPayload = { actorReviewerId: actor.actorReviewerId, actorKeyId: actor.actorKeyId, reviewerId: actor.actorReviewerId, oldKeyId: actor.actorKeyId, newKeyId: 'security-key-rotated', newPublicKeyPem: crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }), reason: 'SCHEDULED_ROTATION', validFrom: new Date(Date.now() - 1000).toISOString(), validUntil: new Date(Date.now() + 86400000).toISOString(), canRevokeKeys: true, registrationEventId: '123e4567-e89b-42d3-a456-426614174002', retirementEventId: '123e4567-e89b-42d3-a456-426614174003', issuedAt: new Date().toISOString() };
    const rotationSignature = crypto.sign(null, Buffer.from(JSON.stringify(buildReviewerKeyRotationPayload(rotationPayload))), pair.privateKey).toString('base64');
    const rotationResponse = await fetch(base + '/reviewer-keys/rotate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...rotationPayload, signature: rotationSignature }) });
    assert.strictEqual(rotationResponse.status, 200);
    assert.strictEqual((await rotationResponse.json()).status, 'ROTATED');
    assert.strictEqual(rotateCalls, 1);
    const rejectedRotation = await fetch(base + '/reviewer-keys/rotate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...rotationPayload, newKeyId: 'tampered-key', signature: rotationSignature }) });
    assert.strictEqual(rejectedRotation.status, 401);
    assert.strictEqual(rotateCalls, 1);
    const payload = {
      ...actor,
      targetReviewerId: 'target-reviewer',
      targetKeyId: 'target-key'
    };
    const sign = value => crypto.sign(
      null,
      Buffer.from(JSON.stringify(buildReviewerKeyRevocationPayload(value))),
      pair.privateKey
    ).toString('base64');
    const valid = { ...actor, signature: sign(payload) };

    const denied = await fetch(base + '/reviewer-keys/target-reviewer/target-key/revoke', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(actor)
    });
    assert.strictEqual(denied.status, 401);
    assert.strictEqual(revokeCalls, 0);

    const accepted = await fetch(base + '/reviewer-keys/target-reviewer/target-key/revoke', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid)
    });
    assert.strictEqual(accepted.status, 200);
    const result = await accepted.json();
    assert.strictEqual(result.status, 'REVOKED');
    assert.strictEqual(result.eventId, eventId);
    assert.strictEqual(revokeCalls, 1);

    canRevokeKeys = false;
    const unauthorizedActor = await fetch(base + '/reviewer-keys/target-reviewer/target-key/revoke', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid)
    });
    assert.strictEqual(unauthorizedActor.status, 401);
    assert.strictEqual(revokeCalls, 1);
    canRevokeKeys = true;
    actorStatus = 'REVOKED';
    const revokedActor = await fetch(base + '/reviewer-keys/target-reviewer/target-key/revoke', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid)
    });
    assert.strictEqual(revokedActor.status, 401);
    assert.strictEqual(revokeCalls, 1);
    actorStatus = 'ACTIVE';

    const stalePayload = {
      ...payload,
      issuedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString()
    };
    const stale = { ...stalePayload, signature: sign(stalePayload) };
    const expired = await fetch(base + '/reviewer-keys/target-reviewer/target-key/revoke', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(stale)
    });
    assert.strictEqual(expired.status, 401);
    assert.strictEqual(revokeCalls, 1);

    const mismatch = await fetch(base + '/reviewer-keys/target-reviewer/other-key/revoke', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid)
    });
    assert.strictEqual(mismatch.status, 401);
    assert.strictEqual(revokeCalls, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  console.log('Reviewer key admin route tests: PASS');
})().catch(error => { console.error(error); process.exit(1); });
