'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildReviewerRpcProofFrame } = require('./reviewer-rpc-proof-frame');

const proof = {
  p_proof_key_id: 'hmac-key-v1',
  p_proof_issued_at: '2026-12-28T09:00:00.000Z'
};
const publicPem = '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----';
const fixtures = {
  revoke: {
    ...proof,
    p_reviewer_id: 'reviewer-a',
    p_key_id: 'key-a',
    p_revoked_by: 'reviewer-admin',
    p_actor_key_id: 'admin-key',
    p_reason: 'Compromised key',
    p_event_id: '123e4567-e89b-42d3-a456-426614174000'
  },
  register: {
    ...proof,
    p_reviewer_id: 'reviewer-new',
    p_key_id: 'key-new',
    p_public_key_pem: publicPem,
    p_can_revoke_keys: false,
    p_can_register_keys: true,
    p_valid_from: '2026-12-28T00:00:00.000Z',
    p_valid_until: '2027-12-28T00:00:00.000Z',
    p_registered_by: 'reviewer-admin',
    p_actor_key_id: 'admin-key',
    p_reason: 'Initial registration',
    p_event_id: '123e4567-e89b-42d3-a456-426614174000'
  },
  rotate: {
    ...proof,
    p_reviewer_id: 'reviewer-a',
    p_old_key_id: 'old-key',
    p_new_key_id: 'new-key',
    p_new_public_key_pem: publicPem,
    p_can_revoke_keys: false,
    p_valid_from: '2026-12-28T00:00:00.000Z',
    p_valid_until: '2027-12-28T00:00:00.000Z',
    p_rotated_by: 'reviewer-admin',
    p_actor_key_id: 'admin-key',
    p_reason: 'Scheduled rotation',
    p_registration_event_id: '123e4567-e89b-42d3-a456-426614174000',
    p_retirement_event_id: '123e4567-e89b-42d3-a456-426614174001'
  }
};

const expected = {
  revoke: '0000001f4e41524d4144415f585f44415441424153455f5250435f50524f4f465f5631000000067265766f6b650000000b686d61632d6b65792d763100000018323032362d31322d32385430393a30303a30302e3030305a0000000a72657669657765722d61000000056b65792d610000000e72657669657765722d61646d696e0000000961646d696e2d6b65790000000f436f6d70726f6d69736564206b65790000002431323365343536372d653839622d343264332d613435362d343236363134313734303030',
  register: '0000001f4e41524d4144415f585f44415441424153455f5250435f50524f4f465f56310000000872656769737465720000000b686d61632d6b65792d763100000018323032362d31322d32385430393a30303a30302e3030305a0000000c72657669657765722d6e6577000000076b65792d6e6577000000372d2d2d2d2d424547494e205055424c4943204b45592d2d2d2d2d0a6162630a2d2d2d2d2d454e44205055424c4943204b45592d2d2d2d2d0000000566616c7365000000047472756500000018323032362d31322d32385430303a30303a30302e3030305a00000018323032372d31322d32385430303a30303a30302e3030305a0000000e72657669657765722d61646d696e0000000961646d696e2d6b657900000014496e697469616c20726567697374726174696f6e0000002431323365343536372d653839622d343264332d613435362d343236363134313734303030',
  rotate: '0000001f4e41524d4144415f585f44415441424153455f5250435f50524f4f465f563100000006726f746174650000000b686d61632d6b65792d763100000018323032362d31322d32385430393a30303a30302e3030305a0000000a72657669657765722d61000000076f6c642d6b6579000000076e65772d6b6579000000372d2d2d2d2d424547494e205055424c4943204b45592d2d2d2d2d0a6162630a2d2d2d2d2d454e44205055424c4943204b45592d2d2d2d2d0000000566616c736500000018323032362d31322d32385430303a30303a30302e3030305a00000018323032372d31322d32385430303a30303a30302e3030305a0000000e72657669657765722d61646d696e0000000961646d696e2d6b6579000000125363686564756c656420726f746174696f6e0000002431323365343536372d653839622d343264332d613435362d3432363631343137343030300000002431323365343536372d653839622d343264332d613435362d343236363134313734303031'
};

const sqlPath = path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-rpc-proof-frame-vectors.sql');
const sql = fs.readFileSync(sqlPath, 'utf8');
for (const operation of Object.keys(fixtures)) {
  const actual = buildReviewerRpcProofFrame(operation, fixtures[operation]).toString('hex');
  assert.strictEqual(actual, expected[operation], operation + ' Node frame must match the independent byte vector');
  assert(sql.includes(expected[operation]), operation + ' SQL parity query must contain the same expected frame');
}
assert(sql.includes('octet_length(value)'));
assert(sql.includes("convert_to(value, 'UTF8')"));
assert(sql.includes('order by ordinal'));
assert(sql.includes('as matches'));
const executableSql = sql.replace(/--.*$/gm, '').replace(/'(?:''|[^'])*'/gs, '');
assert(!/\b(create|alter|insert|update|delete|drop|grant|revoke|truncate|execute)\b/i.test(executableSql),
  'parity SQL must remain read-only and must not execute reviewer RPCs');

console.log('Reviewer RPC PostgreSQL parity vector tests: PASS');
