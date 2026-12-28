-- READ-ONLY cross-language canonical RPC proof-frame vectors.
-- This query does not create objects, read secrets, or execute reviewer RPCs.
-- Compare each SQL-produced frame_hex with the expected Node-side vector.
-- It validates only deterministic framing, not HMAC generation or authorization.

with
expected(operation, expected_frame_hex) as (
  values
    ('revoke', '0000001f4e41524d4144415f585f44415441424153455f5250435f50524f4f465f5631000000067265766f6b650000000b686d61632d6b65792d763100000018323032362d31322d32385430393a30303a30302e3030305a0000000a72657669657765722d61000000056b65792d610000000e72657669657765722d61646d696e0000000961646d696e2d6b65790000000f436f6d70726f6d69736564206b65790000002431323365343536372d653839622d343264332d613435362d343236363134313734303030'),
    ('register', '0000001f4e41524d4144415f585f44415441424153455f5250435f50524f4f465f56310000000872656769737465720000000b686d61632d6b65792d763100000018323032362d31322d32385430393a30303a30302e3030305a0000000c72657669657765722d6e6577000000076b65792d6e6577000000372d2d2d2d2d424547494e205055424c4943204b45592d2d2d2d2d0a6162630a2d2d2d2d2d454e44205055424c4943204b45592d2d2d2d2d0000000566616c7365000000047472756500000018323032362d31322d32385430303a30303a30302e3030305a00000018323032372d31322d32385430303a30303a30302e3030305a0000000e72657669657765722d61646d696e0000000961646d696e2d6b657900000014496e697469616c20726567697374726174696f6e0000002431323365343536372d653839622d343264332d613435362d343236363134313734303030'),
    ('rotate', '0000001f4e41524d4144415f585f44415441424153455f5250435f50524f4f465f563100000006726f746174650000000b686d61632d6b65792d763100000018323032362d31322d32385430393a30303a30302e3030305a0000000a72657669657765722d61000000076f6c642d6b6579000000076e65772d6b6579000000372d2d2d2d2d424547494e205055424c4943204b45592d2d2d2d2d0a6162630a2d2d2d2d2d454e44205055424c4943204b45592d2d2d2d2d0000000566616c736500000018323032362d31322d32385430303a30303a30302e3030305a00000018323032372d31322d32385430303a30303a30302e3030305a0000000e72657669657765722d61646d696e0000000961646d696e2d6b6579000000125363686564756c656420726f746174696f6e0000002431323365343536372d653839622d343264332d613435362d3432363631343137343030300000002431323365343536372d653839622d343264332d613435362d343236363134313734303031')
),
fields(operation, ordinal, value) as (
  values
    ('revoke', 1, 'NARMADA_X_DATABASE_RPC_PROOF_V1'),
    ('revoke', 2, 'revoke'),
    ('revoke', 3, 'hmac-key-v1'),
    ('revoke', 4, '2026-12-28T09:00:00.000Z'),
    ('revoke', 5, 'reviewer-a'),
    ('revoke', 6, 'key-a'),
    ('revoke', 7, 'reviewer-admin'),
    ('revoke', 8, 'admin-key'),
    ('revoke', 9, 'Compromised key'),
    ('revoke', 10, '123e4567-e89b-42d3-a456-426614174000'),

    ('register', 1, 'NARMADA_X_DATABASE_RPC_PROOF_V1'),
    ('register', 2, 'register'),
    ('register', 3, 'hmac-key-v1'),
    ('register', 4, '2026-12-28T09:00:00.000Z'),
    ('register', 5, 'reviewer-new'),
    ('register', 6, 'key-new'),
    ('register', 7, E'-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----'),
    ('register', 8, 'false'),
    ('register', 9, 'true'),
    ('register', 10, '2026-12-28T00:00:00.000Z'),
    ('register', 11, '2027-12-28T00:00:00.000Z'),
    ('register', 12, 'reviewer-admin'),
    ('register', 13, 'admin-key'),
    ('register', 14, 'Initial registration'),
    ('register', 15, '123e4567-e89b-42d3-a456-426614174000'),

    ('rotate', 1, 'NARMADA_X_DATABASE_RPC_PROOF_V1'),
    ('rotate', 2, 'rotate'),
    ('rotate', 3, 'hmac-key-v1'),
    ('rotate', 4, '2026-12-28T09:00:00.000Z'),
    ('rotate', 5, 'reviewer-a'),
    ('rotate', 6, 'old-key'),
    ('rotate', 7, 'new-key'),
    ('rotate', 8, E'-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----'),
    ('rotate', 9, 'false'),
    ('rotate', 10, '2026-12-28T00:00:00.000Z'),
    ('rotate', 11, '2027-12-28T00:00:00.000Z'),
    ('rotate', 12, 'reviewer-admin'),
    ('rotate', 13, 'admin-key'),
    ('rotate', 14, 'Scheduled rotation'),
    ('rotate', 15, '123e4567-e89b-42d3-a456-426614174000'),
    ('rotate', 16, '123e4567-e89b-42d3-a456-426614174001')
),
actual as (
  select
    operation,
    string_agg(
      lpad(to_hex(octet_length(value)), 8, '0') || encode(convert_to(value, 'UTF8'), 'hex'),
      '' order by ordinal
    ) as actual_frame_hex
  from fields
  group by operation
)
select
  e.operation,
  e.expected_frame_hex,
  a.actual_frame_hex,
  e.expected_frame_hex = a.actual_frame_hex as matches
from expected e
join actual a using (operation)
order by e.operation;
