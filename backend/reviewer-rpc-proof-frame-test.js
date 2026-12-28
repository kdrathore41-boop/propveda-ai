'use strict';

const assert = require('assert');
const { buildReviewerRpcProofFrame, REVIEWER_RPC_PROOF_SCHEMAS } = require('./reviewer-rpc-proof-frame');

const base = {
  p_proof_key_id: 'hmac-key-v1',
  p_proof_issued_at: '2026-12-28T09:00:00.000Z',
  p_reviewer_id: 'reviewer-a',
  p_key_id: 'key-a',
  p_revoked_by: 'reviewer-admin',
  p_actor_key_id: 'admin-key',
  p_reason: 'Compromised key',
  p_event_id: '123e4567-e89b-42d3-a456-426614174000'
};

const frame = buildReviewerRpcProofFrame('revoke', base);
assert(Buffer.isBuffer(frame), 'proof frame must be a Buffer');
assert.strictEqual(frame.toString('hex'), buildReviewerRpcProofFrame('revoke', { ...base }).toString('hex'),
  'identical inputs must produce identical frames');

for (const field of Object.keys(base).filter(name => !name.startsWith('p_proof_'))) {
  const changed = { ...base, [field]: field === 'p_event_id'
    ? '123e4567-e89b-42d3-a456-426614174001'
    : base[field] + 'x' };
  assert.notStrictEqual(buildReviewerRpcProofFrame('revoke', changed).toString('hex'), frame.toString('hex'),
    'every security-relevant field must be bound: ' + field);
}

assert.notStrictEqual(buildReviewerRpcProofFrame('revoke', { ...base, p_proof_key_id: 'hmac-key-v2' }).toString('hex'), frame.toString('hex'), 'proof key version must be bound');
assert.notStrictEqual(buildReviewerRpcProofFrame('revoke', { ...base, p_proof_issued_at: '2026-12-28T09:00:01.000Z' }).toString('hex'), frame.toString('hex'), 'proof issue time must be bound');
assert.throws(() => buildReviewerRpcProofFrame('unknown', base), /Unsupported/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: null }), /required/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_event_id: base.p_event_id.toUpperCase() }), /UUID/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: 'é'.repeat(251) }), /byte limit/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: 'é' }), /NFC/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: 'nul\u0000byte' }), /NUL/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: String.fromCharCode(0xD800) }), /Unicode scalar/);
assert.throws(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: String.fromCharCode(0xDC00) }), /Unicode scalar/);
assert.doesNotThrow(() => buildReviewerRpcProofFrame('revoke', { ...base, p_reason: 'valid supplementary character 😀' }),
  'valid Unicode surrogate pairs must remain supported');

const registration = {
  p_proof_key_id: base.p_proof_key_id, p_proof_issued_at: base.p_proof_issued_at,
  p_reviewer_id: 'reviewer-new', p_key_id: 'key-new',
  p_public_key_pem: '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----',
  p_can_revoke_keys: true, p_can_register_keys: false,
  p_valid_from: '2026-12-28T00:00:00.000Z', p_valid_until: '2027-12-28T00:00:00.000Z',
  p_registered_by: 'reviewer-admin', p_actor_key_id: 'admin-key',
  p_reason: 'Initial registration', p_event_id: base.p_event_id
};
const registered = buildReviewerRpcProofFrame('register', registration);
const pemWithFinalLf = { ...registration, p_public_key_pem: registration.p_public_key_pem + '\\n' };
const pemWithFinalCrlf = { ...registration, p_public_key_pem: registration.p_public_key_pem.replace(/\\n/g, '\\r\\n') + '\\r\\n' };
assert.doesNotThrow(() => buildReviewerRpcProofFrame('register', pemWithFinalLf),
  'standard PEM final LF must be preserved and accepted');
assert.doesNotThrow(() => buildReviewerRpcProofFrame('register', pemWithFinalCrlf),
  'standard PEM final CRLF must be preserved and accepted');
assert.notStrictEqual(buildReviewerRpcProofFrame('register', pemWithFinalLf).toString('hex'), registered.toString('hex'),
  'PEM final newline bytes must be bound into the frame');
assert.throws(() => buildReviewerRpcProofFrame('register', { ...registration, p_public_key_pem: ' ' + registration.p_public_key_pem }),
  /leading or extra trailing whitespace/);
assert.notStrictEqual(registered.toString('hex'),
  buildReviewerRpcProofFrame('register', { ...registration, p_can_register_keys: true }).toString('hex'),
  'registrar capability must be bound into the proof');
assert.throws(() => buildReviewerRpcProofFrame('register', { ...registration, p_valid_from: '2026-12-28T00:00:00Z' }), /canonical UTC ISO-8601/);
assert.throws(() => buildReviewerRpcProofFrame('register', { ...registration, p_valid_from: '0000-12-28T00:00:00.000Z' }), /canonical UTC ISO-8601/);

const rotation = {
  p_proof_key_id: base.p_proof_key_id, p_proof_issued_at: base.p_proof_issued_at,
  p_reviewer_id: 'reviewer-a', p_old_key_id: 'old-key', p_new_key_id: 'new-key',
  p_new_public_key_pem: registration.p_public_key_pem, p_can_revoke_keys: false,
  p_valid_from: registration.p_valid_from, p_valid_until: registration.p_valid_until,
  p_rotated_by: 'reviewer-admin', p_actor_key_id: 'admin-key',
  p_reason: 'Scheduled rotation',
  p_registration_event_id: base.p_event_id,
  p_retirement_event_id: '123e4567-e89b-42d3-a456-426614174001'
};
assert.notStrictEqual(buildReviewerRpcProofFrame('rotate', rotation).toString('hex'),
  buildReviewerRpcProofFrame('rotate', { ...rotation, p_retirement_event_id: base.p_event_id }).toString('hex'),
  'both rotation event IDs must be bound');


function changedValue(type, value) {
  if (type === 'boolean') return !value;
  if (type === 'uuid') return value === '123e4567-e89b-42d3-a456-426614174000'
    ? '123e4567-e89b-42d3-a456-426614174001'
    : '123e4567-e89b-42d3-a456-426614174000';
  if (type === 'timestamp') return value === '2026-12-28T09:00:00.000Z'
    ? '2026-12-28T09:00:01.000Z' : '2026-12-28T09:00:00.000Z';
  return value + 'x';
}

const operationFixtures = { revoke: base, register: registration, rotate: rotation };
for (const [operation, schema] of Object.entries(REVIEWER_RPC_PROOF_SCHEMAS)) {
  const fixture = operationFixtures[operation];
  const original = buildReviewerRpcProofFrame(operation, fixture);
  for (const [field, type] of schema) {
    assert(Object.prototype.hasOwnProperty.call(fixture, field), operation + ' fixture missing ' + field);
    const altered = { ...fixture, [field]: changedValue(type, fixture[field]) };
    assert.notStrictEqual(buildReviewerRpcProofFrame(operation, altered).toString('hex'), original.toString('hex'),
      operation + ' frame must bind every RPC argument: ' + field);
    const missing = { ...fixture };
    delete missing[field];
    assert.throws(() => buildReviewerRpcProofFrame(operation, missing), new RegExp(field));
  }
}
assert.notStrictEqual(buildReviewerRpcProofFrame('revoke', base).toString('hex'),
  buildReviewerRpcProofFrame('register', registration).toString('hex'),
  'operation/domain separation must distinguish operation frames');

console.log('Reviewer RPC canonical proof frame tests: PASS');
