'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '202612280006_narmada_x_reviewer_rpc_hmac_proof.sql'), 'utf8');
const preflight = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-rpc-hmac-preflight.sql'), 'utf8');
const parity = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-rpc-proof-frame-helper-parity.sql'), 'utf8');
const runbook = fs.readFileSync(path.join(__dirname, '..', 'docs', 'narmada-x-reviewer-rpc-hmac-operations.md'), 'utf8');
const directCallNegative = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-reviewer-rpc-hmac-direct-call-negative.sql'), 'utf8');
const registerRotateNegative = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-reviewer-rpc-hmac-register-rotate-negative.sql'), 'utf8');
const negativeCases = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-reviewer-rpc-hmac-negative-cases.sql'), 'utf8');

for (const required of [
  'extensions.hmac', 'clock_timestamp()',
  'private.narmada_x_rpc_proof_keys', 'private.narmada_x_rpc_proof_uses','Reviewer RPC proof-use records are append-only',
  'p_proof_key_id', 'p_proof_issued_at', 'p_proof_mac',
  'Reviewer RPC proof is outside allowed time window',
  'Reviewer RPC proof has already been used',
  'for v_i in 0..31 loop', 'security definer', "set search_path=''",
  'revoke all on schema private from public, anon, authenticated, service_role',
  'grant execute on function public.register_narmada_x_reviewer_key',
  'grant execute on function public.rotate_narmada_x_reviewer_key',
  'grant execute on function public.revoke_narmada_x_reviewer_key',
  'coalesce(p_can_register_keys,false)', 'pg_catalog.strpos', 'pg_catalog.normalize(p_value, NFC)', 'must be NFC-normalized',
  'pg_catalog.cardinality(p_arguments)<>v_expected_count', 'Reviewer RPC proof argument count',
  "pg_catalog.octet_length(pg_catalog.convert_to(v_value,'UTF8'))>v_limit",
  'Reviewer RPC proof field exceeds its UTF-8 byte limit', 'v_limits:=array[120,120,120,120,500,36]',
  'v_limits:=array[120,120,4096,5,5,24,24,120,120,500,36]',
  'v_limits:=array[120,120,120,4096,5,24,24,120,120,500,36,36]',
  "pg_catalog.date_trunc('milliseconds',p_proof_issued_at)<>p_proof_issued_at",
  "pg_catalog.octet_length(pg_catalog.convert_to(v_issued,'UTF8'))<>24",
  'Reviewer RPC proof timestamp is outside canonical ISO-8601 range',
  'pg_catalog.isfinite(p_valid_from)', "pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until",
  "p_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}]) assert(migration.toLowerCase().includes(required.toLowerCase()), 'migration missing security invariant: ' + required);

assert.strictEqual((migration.match(/^create or replace function public\.register_narmada_x_reviewer_key\(/gm) || []).length, 1,
  'migration must define exactly one registration RPC wrapper');
assert.strictEqual((migration.match(/^create or replace function public\.rotate_narmada_x_reviewer_key\(/gm) || []).length, 1,
  'migration must define exactly one rotation RPC wrapper');
assert.strictEqual((migration.match(/^create or replace function public\.revoke_narmada_x_reviewer_key\(/gm) || []).length, 1,
  'migration must define exactly one revocation RPC wrapper');
assert.strictEqual((migration.match(/perform private\.narmada_x_verify_rpc_proof\(/g) || []).length, 3,
  'all three SECURITY DEFINER RPCs must invoke the database-side proof verifier');
assert(!/^as \$$/m.test(migration) && !/^\$;$/m.test(migration),
  'migration must not contain malformed single-dollar PL/pgSQL delimiters');
assert.strictEqual((migration.match(/^(?:as|do) \$\$/gm) || []).length,
  (migration.match(/^\$\$;$/gm) || []).length,
  'all PL/pgSQL dollar-quoted function bodies must have balanced delimiters');
assert(migration.includes('drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);'),
  'legacy 11-argument registration overload must be dropped to prevent unsigned service_role bypass');
assert(migration.includes('drop function if exists public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid);'),
  'legacy unsigned revoke overload must be dropped');
assert(migration.includes('drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);'),
  'legacy unsigned rotate overload must be dropped');
assert(!/grant\s+execute[^;]*bootstrap_narmada_x_first_reviewer/i.test(migration),
  'SQL-operator-only first reviewer bootstrap must not be exposed through the HMAC API migration');
assert(!/narmada_x_rpc_placeholder|YOUR_SECRET|[0-9a-f]{64}/i.test(migration),
  'migration must not contain placeholders or HMAC secret material');
assert(!/grant\s+execute[^;]*private\.narmada_x_verify_rpc_proof/i.test(migration),
  'private proof verifier must not be granted to API roles');
for (const required of [
  'postgrest_schema_config_detected',
  'private_not_exposed_to_postgrest', 'service_role_cannot_call_proof_verifier',
  'service_role_cannot_read_proof_key_registry',
  'service_role_cannot_mutate_proof_key_registry',
  'reviewer_wrappers_secure_definer_with_pinned_search_path',
  'wrapper_owner_matches_private_registry_owner',
  'proof_verifier_invoker_with_pinned_search_path',
  'private_helpers_executable_by_reviewer_wrapper_owner',
  'count(*)=6 and bool_and(has_function_privilege',
  'service_role_can_call_registration_rpc',
  'service_role_can_call_rotation_rpc',
  'service_role_can_call_revocation_rpc',
  'exactly_one_register_rpc_overload', 'exactly_one_rotate_rpc_overload',
  'exactly_one_revoke_rpc_overload', 'service_role_cannot_bootstrap_first_reviewer',
  'service_role_cannot_directly_mutate_reviewer_keys',
  'service_role_cannot_directly_mutate_reviewer_events'
]) assert(preflight.includes(required), 'preflight missing API/private-registry security check: ' + required);
assert(!/vault\./i.test(preflight), 'preflight must not assume Vault can protect secrets from service_role');
assert(migration.includes("secret_hex text not null check (secret_hex ~ '^[0-9a-f]{64}$')"),
  'proof-key registry must validate and store a 32-byte lowercase hex key');
assert(!/vault\.decrypted_secrets|vault_secret_name/i.test(migration),
  'HMAC verifier must not rely on Vault because service_role can read Vault secrets');
assert(preflight.includes('service_role_cannot_read_proof_key_registry'),
  'preflight must verify service_role cannot read the private proof-key registry');

assert(parity.includes('private.narmada_x_build_rpc_proof_frame'));
assert.strictEqual((parity.match(/'hmac-key-v1'/g) || []).length, 3, 'SQL helper parity must cover all operations');
assert(runbook.includes('NARMADA_X_RPC_HMAC_KEYS_JSON'));
assert(runbook.includes('Rotation'));
assert(runbook.includes('Do not apply the migration'));
assert(directCallNegative.includes('set local role service_role'));
assert.strictEqual((directCallNegative.match(/Invalid reviewer RPC proof frame/g) || []).length, 3,
  'direct service_role negative test must assert proof-frame rejection for all three RPCs');
assert.strictEqual((directCallNegative.match(/SECURITY FAILURE:/g) || []).length, 3,
  'direct service_role negative test must fail if any RPC accepts missing proof');
for (const scenario of ['wrong_mac', 'altered_argument', 'stale_timestamp', 'future_timestamp', 'replayed_proof_uuid', 'retired_key', 'unknown_key']) {
  assert(negativeCases.includes("'" + scenario + "'"), 'staging negative SQL must cover ' + scenario);
}
assert(negativeCases.includes('set local role service_role'), 'negative SQL must invoke RPC as service_role');
assert(negativeCases.includes('rollback;'), 'negative SQL must roll back its replay fixture and all test work');
assert(negativeCases.includes('decode(proof_secret,\'hex\')') && !negativeCases.includes('decrypted_secret'),
  'negative SQL must use the declared proof_secret alias when computing test MACs');
assert(negativeCases.includes('nx_hmac_negative_baseline'), 'negative SQL must assert no reviewer state/event writes');
assert(negativeCases.includes("status='RETIRED'"), 'staging negative SQL must temporarily exercise retired proof-key rejection');
assert(negativeCases.includes("'narmada-x-unknown-test-key'"), 'staging negative SQL must exercise unknown proof-key rejection');
assert(negativeCases.includes('SECURITY FAILURE: unknown HMAC proof key was accepted'), 'staging negative SQL must actually invoke the unknown-key RPC case');
assert(negativeCases.includes('PASS: unknown HMAC proof key rejected'), 'staging negative SQL must assert the expected unknown-key rejection');
assert(negativeCases.includes("status='ACTIVE', retired_at=null"), 'staging negative SQL must restore the key before final assertions');
assert.strictEqual((negativeCases.match(/^do \$\$/gm) || []).length,
  (negativeCases.match(/^\$\$;$/gm) || []).length,
  'staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(!/^do \$(?=\s*$)/m.test(negativeCases) && !/^\$;$/m.test(negativeCases),
  'staging negative SQL must not contain malformed single-dollar delimiters');
assert(registerRotateNegative.includes('register rejects altered signed argument'), 'staging SQL must verify register argument binding');
assert(registerRotateNegative.includes('rotate rejects altered signed argument'), 'staging SQL must verify rotate argument binding');
assert(registerRotateNegative.includes('altered register/rotate calls made no persistent reviewer or proof-use writes'), 'register/rotate negative SQL must assert rollback invariants');
assert(registerRotateNegative.includes('rollback;'), 'register/rotate negative SQL must roll back all test work');
assert.strictEqual((registerRotateNegative.match(/^do \\$\\$/gm) || []).length,
  (registerRotateNegative.match(/^\\$\\$;$/gm) || []).length,
  'register/rotate staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(registerRotateNegative.includes("'register',k.key_id,a.issued_at"), 'register fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("'rotate',k.key_id,a.issued_at"), 'rotate fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("set local role service_role"), 'register/rotate negative calls must execute under service_role');
assert(registerRotateNegative.includes("grant select on nx_register_hmac_fixture,nx_rotate_hmac_fixture to service_role"), 'fixtures must explicitly grant only SELECT to service_role');
assert(!registerRotateNegative.includes('select *, encode(extensions.hmac(proof_frame,decode(secret_hex'),
  'temporary service_role fixtures must not expose the HMAC secret');

console.log('Reviewer RPC HMAC migration security invariants: PASS');
",
  "p_registration_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}]) assert(migration.toLowerCase().includes(required.toLowerCase()), 'migration missing security invariant: ' + required);

assert.strictEqual((migration.match(/perform private\.narmada_x_verify_rpc_proof\(/g) || []).length, 3,
  'all three SECURITY DEFINER RPCs must invoke the database-side proof verifier');
assert(!/^as \$$/m.test(migration) && !/^\$;$/m.test(migration),
  'migration must not contain malformed single-dollar PL/pgSQL delimiters');
assert.strictEqual((migration.match(/^(?:as|do) \$\$/gm) || []).length,
  (migration.match(/^\$\$;$/gm) || []).length,
  'all PL/pgSQL dollar-quoted function bodies must have balanced delimiters');
assert(migration.includes('drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);'),
  'legacy 11-argument registration overload must be dropped to prevent unsigned service_role bypass');
assert(migration.includes('drop function if exists public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid);'),
  'legacy unsigned revoke overload must be dropped');
assert(migration.includes('drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);'),
  'legacy unsigned rotate overload must be dropped');
assert(!/grant\s+execute[^;]*bootstrap_narmada_x_first_reviewer/i.test(migration),
  'SQL-operator-only first reviewer bootstrap must not be exposed through the HMAC API migration');
assert(!/narmada_x_rpc_placeholder|YOUR_SECRET|[0-9a-f]{64}/i.test(migration),
  'migration must not contain placeholders or HMAC secret material');
assert(!/grant\s+execute[^;]*private\.narmada_x_verify_rpc_proof/i.test(migration),
  'private proof verifier must not be granted to API roles');
for (const required of [
  'postgrest_schema_config_detected',
  'private_not_exposed_to_postgrest', 'service_role_cannot_call_proof_verifier',
  'service_role_cannot_read_proof_key_registry',
  'service_role_cannot_mutate_proof_key_registry',
  'reviewer_wrappers_secure_definer_with_pinned_search_path',
  'wrapper_owner_matches_private_registry_owner',
  'proof_verifier_invoker_with_pinned_search_path',
  'private_helpers_executable_by_reviewer_wrapper_owner',
  'count(*)=6 and bool_and(has_function_privilege',
  'service_role_can_call_registration_rpc',
  'service_role_can_call_rotation_rpc',
  'service_role_can_call_revocation_rpc',
  'exactly_one_register_rpc_overload', 'exactly_one_rotate_rpc_overload',
  'exactly_one_revoke_rpc_overload', 'service_role_cannot_bootstrap_first_reviewer',
  'service_role_cannot_directly_mutate_reviewer_keys',
  'service_role_cannot_directly_mutate_reviewer_events'
]) assert(preflight.includes(required), 'preflight missing API/private-registry security check: ' + required);
assert(!/vault\./i.test(preflight), 'preflight must not assume Vault can protect secrets from service_role');
assert(migration.includes("secret_hex text not null check (secret_hex ~ '^[0-9a-f]{64}$')"),
  'proof-key registry must validate and store a 32-byte lowercase hex key');
assert(!/vault\.decrypted_secrets|vault_secret_name/i.test(migration),
  'HMAC verifier must not rely on Vault because service_role can read Vault secrets');
assert(preflight.includes('service_role_cannot_read_proof_key_registry'),
  'preflight must verify service_role cannot read the private proof-key registry');

assert(parity.includes('private.narmada_x_build_rpc_proof_frame'));
assert.strictEqual((parity.match(/'hmac-key-v1'/g) || []).length, 3, 'SQL helper parity must cover all operations');
assert(runbook.includes('NARMADA_X_RPC_HMAC_KEYS_JSON'));
assert(runbook.includes('Rotation'));
assert(runbook.includes('Do not apply the migration'));
assert(directCallNegative.includes('set local role service_role'));
assert.strictEqual((directCallNegative.match(/Invalid reviewer RPC proof frame/g) || []).length, 3,
  'direct service_role negative test must assert proof-frame rejection for all three RPCs');
assert.strictEqual((directCallNegative.match(/SECURITY FAILURE:/g) || []).length, 3,
  'direct service_role negative test must fail if any RPC accepts missing proof');
for (const scenario of ['wrong_mac', 'altered_argument', 'stale_timestamp', 'future_timestamp', 'replayed_proof_uuid', 'retired_key', 'unknown_key']) {
  assert(negativeCases.includes("'" + scenario + "'"), 'staging negative SQL must cover ' + scenario);
}
assert(negativeCases.includes('set local role service_role'), 'negative SQL must invoke RPC as service_role');
assert(negativeCases.includes('rollback;'), 'negative SQL must roll back its replay fixture and all test work');
assert(negativeCases.includes('decode(proof_secret,\'hex\')') && !negativeCases.includes('decrypted_secret'),
  'negative SQL must use the declared proof_secret alias when computing test MACs');
assert(negativeCases.includes('nx_hmac_negative_baseline'), 'negative SQL must assert no reviewer state/event writes');
assert(negativeCases.includes("status='RETIRED'"), 'staging negative SQL must temporarily exercise retired proof-key rejection');
assert(negativeCases.includes("'narmada-x-unknown-test-key'"), 'staging negative SQL must exercise unknown proof-key rejection');
assert(negativeCases.includes('SECURITY FAILURE: unknown HMAC proof key was accepted'), 'staging negative SQL must actually invoke the unknown-key RPC case');
assert(negativeCases.includes('PASS: unknown HMAC proof key rejected'), 'staging negative SQL must assert the expected unknown-key rejection');
assert(negativeCases.includes("status='ACTIVE', retired_at=null"), 'staging negative SQL must restore the key before final assertions');
assert.strictEqual((negativeCases.match(/^do \$\$/gm) || []).length,
  (negativeCases.match(/^\$\$;$/gm) || []).length,
  'staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(!/^do \$(?=\s*$)/m.test(negativeCases) && !/^\$;$/m.test(negativeCases),
  'staging negative SQL must not contain malformed single-dollar delimiters');
assert(registerRotateNegative.includes('register rejects altered signed argument'), 'staging SQL must verify register argument binding');
assert(registerRotateNegative.includes('rotate rejects altered signed argument'), 'staging SQL must verify rotate argument binding');
assert(registerRotateNegative.includes('altered register/rotate calls made no persistent reviewer or proof-use writes'), 'register/rotate negative SQL must assert rollback invariants');
assert(registerRotateNegative.includes('rollback;'), 'register/rotate negative SQL must roll back all test work');
assert.strictEqual((registerRotateNegative.match(/^do \\$\\$/gm) || []).length,
  (registerRotateNegative.match(/^\\$\\$;$/gm) || []).length,
  'register/rotate staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(registerRotateNegative.includes("'register',k.key_id,a.issued_at"), 'register fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("'rotate',k.key_id,a.issued_at"), 'rotate fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("set local role service_role"), 'register/rotate negative calls must execute under service_role');
assert(registerRotateNegative.includes("grant select on nx_register_hmac_fixture,nx_rotate_hmac_fixture to service_role"), 'fixtures must explicitly grant only SELECT to service_role');
assert(!registerRotateNegative.includes('select *, encode(extensions.hmac(proof_frame,decode(secret_hex'),
  'temporary service_role fixtures must not expose the HMAC secret');

console.log('Reviewer RPC HMAC migration security invariants: PASS');
",
  "p_retirement_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}]) assert(migration.toLowerCase().includes(required.toLowerCase()), 'migration missing security invariant: ' + required);

assert.strictEqual((migration.match(/perform private\.narmada_x_verify_rpc_proof\(/g) || []).length, 3,
  'all three SECURITY DEFINER RPCs must invoke the database-side proof verifier');
assert(!/^as \$$/m.test(migration) && !/^\$;$/m.test(migration),
  'migration must not contain malformed single-dollar PL/pgSQL delimiters');
assert.strictEqual((migration.match(/^(?:as|do) \$\$/gm) || []).length,
  (migration.match(/^\$\$;$/gm) || []).length,
  'all PL/pgSQL dollar-quoted function bodies must have balanced delimiters');
assert(migration.includes('drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);'),
  'legacy 11-argument registration overload must be dropped to prevent unsigned service_role bypass');
assert(migration.includes('drop function if exists public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid);'),
  'legacy unsigned revoke overload must be dropped');
assert(migration.includes('drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);'),
  'legacy unsigned rotate overload must be dropped');
assert(!/grant\s+execute[^;]*bootstrap_narmada_x_first_reviewer/i.test(migration),
  'SQL-operator-only first reviewer bootstrap must not be exposed through the HMAC API migration');
assert(!/narmada_x_rpc_placeholder|YOUR_SECRET|[0-9a-f]{64}/i.test(migration),
  'migration must not contain placeholders or HMAC secret material');
assert(!/grant\s+execute[^;]*private\.narmada_x_verify_rpc_proof/i.test(migration),
  'private proof verifier must not be granted to API roles');
for (const required of [
  'postgrest_schema_config_detected',
  'private_not_exposed_to_postgrest', 'service_role_cannot_call_proof_verifier',
  'service_role_cannot_read_proof_key_registry',
  'service_role_cannot_mutate_proof_key_registry',
  'reviewer_wrappers_secure_definer_with_pinned_search_path',
  'wrapper_owner_matches_private_registry_owner',
  'proof_verifier_invoker_with_pinned_search_path',
  'private_helpers_executable_by_reviewer_wrapper_owner',
  'count(*)=6 and bool_and(has_function_privilege',
  'service_role_can_call_registration_rpc',
  'service_role_can_call_rotation_rpc',
  'service_role_can_call_revocation_rpc',
  'exactly_one_register_rpc_overload', 'exactly_one_rotate_rpc_overload',
  'exactly_one_revoke_rpc_overload', 'service_role_cannot_bootstrap_first_reviewer',
  'service_role_cannot_directly_mutate_reviewer_keys',
  'service_role_cannot_directly_mutate_reviewer_events'
]) assert(preflight.includes(required), 'preflight missing API/private-registry security check: ' + required);
assert(!/vault\./i.test(preflight), 'preflight must not assume Vault can protect secrets from service_role');
assert(migration.includes("secret_hex text not null check (secret_hex ~ '^[0-9a-f]{64}$')"),
  'proof-key registry must validate and store a 32-byte lowercase hex key');
assert(!/vault\.decrypted_secrets|vault_secret_name/i.test(migration),
  'HMAC verifier must not rely on Vault because service_role can read Vault secrets');
assert(preflight.includes('service_role_cannot_read_proof_key_registry'),
  'preflight must verify service_role cannot read the private proof-key registry');

assert(parity.includes('private.narmada_x_build_rpc_proof_frame'));
assert.strictEqual((parity.match(/'hmac-key-v1'/g) || []).length, 3, 'SQL helper parity must cover all operations');
assert(runbook.includes('NARMADA_X_RPC_HMAC_KEYS_JSON'));
assert(runbook.includes('Rotation'));
assert(runbook.includes('Do not apply the migration'));
assert(directCallNegative.includes('set local role service_role'));
assert.strictEqual((directCallNegative.match(/Invalid reviewer RPC proof frame/g) || []).length, 3,
  'direct service_role negative test must assert proof-frame rejection for all three RPCs');
assert.strictEqual((directCallNegative.match(/SECURITY FAILURE:/g) || []).length, 3,
  'direct service_role negative test must fail if any RPC accepts missing proof');
for (const scenario of ['wrong_mac', 'altered_argument', 'stale_timestamp', 'future_timestamp', 'replayed_proof_uuid', 'retired_key', 'unknown_key']) {
  assert(negativeCases.includes("'" + scenario + "'"), 'staging negative SQL must cover ' + scenario);
}
assert(negativeCases.includes('set local role service_role'), 'negative SQL must invoke RPC as service_role');
assert(negativeCases.includes('rollback;'), 'negative SQL must roll back its replay fixture and all test work');
assert(negativeCases.includes('decode(proof_secret,\'hex\')') && !negativeCases.includes('decrypted_secret'),
  'negative SQL must use the declared proof_secret alias when computing test MACs');
assert(negativeCases.includes('nx_hmac_negative_baseline'), 'negative SQL must assert no reviewer state/event writes');
assert(negativeCases.includes("status='RETIRED'"), 'staging negative SQL must temporarily exercise retired proof-key rejection');
assert(negativeCases.includes("'narmada-x-unknown-test-key'"), 'staging negative SQL must exercise unknown proof-key rejection');
assert(negativeCases.includes('SECURITY FAILURE: unknown HMAC proof key was accepted'), 'staging negative SQL must actually invoke the unknown-key RPC case');
assert(negativeCases.includes('PASS: unknown HMAC proof key rejected'), 'staging negative SQL must assert the expected unknown-key rejection');
assert(negativeCases.includes("status='ACTIVE', retired_at=null"), 'staging negative SQL must restore the key before final assertions');
assert.strictEqual((negativeCases.match(/^do \$\$/gm) || []).length,
  (negativeCases.match(/^\$\$;$/gm) || []).length,
  'staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(!/^do \$(?=\s*$)/m.test(negativeCases) && !/^\$;$/m.test(negativeCases),
  'staging negative SQL must not contain malformed single-dollar delimiters');
assert(registerRotateNegative.includes('register rejects altered signed argument'), 'staging SQL must verify register argument binding');
assert(registerRotateNegative.includes('rotate rejects altered signed argument'), 'staging SQL must verify rotate argument binding');
assert(registerRotateNegative.includes('altered register/rotate calls made no persistent reviewer or proof-use writes'), 'register/rotate negative SQL must assert rollback invariants');
assert(registerRotateNegative.includes('rollback;'), 'register/rotate negative SQL must roll back all test work');
assert.strictEqual((registerRotateNegative.match(/^do \\$\\$/gm) || []).length,
  (registerRotateNegative.match(/^\\$\\$;$/gm) || []).length,
  'register/rotate staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(registerRotateNegative.includes("'register',k.key_id,a.issued_at"), 'register fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("'rotate',k.key_id,a.issued_at"), 'rotate fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("set local role service_role"), 'register/rotate negative calls must execute under service_role');
assert(registerRotateNegative.includes("grant select on nx_register_hmac_fixture,nx_rotate_hmac_fixture to service_role"), 'fixtures must explicitly grant only SELECT to service_role');
assert(!registerRotateNegative.includes('select *, encode(extensions.hmac(proof_frame,decode(secret_hex'),
  'temporary service_role fixtures must not expose the HMAC secret');

console.log('Reviewer RPC HMAC migration security invariants: PASS');
",
  "pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1",
  "pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999"
]) assert(migration.toLowerCase().includes(required.toLowerCase()), 'migration missing security invariant: ' + required);

assert.strictEqual((migration.match(/perform private\.narmada_x_verify_rpc_proof\(/g) || []).length, 3,
  'all three SECURITY DEFINER RPCs must invoke the database-side proof verifier');
assert(!/^as \$$/m.test(migration) && !/^\$;$/m.test(migration),
  'migration must not contain malformed single-dollar PL/pgSQL delimiters');
assert.strictEqual((migration.match(/^(?:as|do) \$\$/gm) || []).length,
  (migration.match(/^\$\$;$/gm) || []).length,
  'all PL/pgSQL dollar-quoted function bodies must have balanced delimiters');
assert(migration.includes('drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);'),
  'legacy 11-argument registration overload must be dropped to prevent unsigned service_role bypass');
assert(migration.includes('drop function if exists public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid);'),
  'legacy unsigned revoke overload must be dropped');
assert(migration.includes('drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);'),
  'legacy unsigned rotate overload must be dropped');
assert(!/grant\s+execute[^;]*bootstrap_narmada_x_first_reviewer/i.test(migration),
  'SQL-operator-only first reviewer bootstrap must not be exposed through the HMAC API migration');
assert(!/narmada_x_rpc_placeholder|YOUR_SECRET|[0-9a-f]{64}/i.test(migration),
  'migration must not contain placeholders or HMAC secret material');
assert(!/grant\s+execute[^;]*private\.narmada_x_verify_rpc_proof/i.test(migration),
  'private proof verifier must not be granted to API roles');
for (const required of [
  'postgrest_schema_config_detected',
  'private_not_exposed_to_postgrest', 'service_role_cannot_call_proof_verifier',
  'service_role_cannot_read_proof_key_registry',
  'service_role_cannot_mutate_proof_key_registry',
  'reviewer_wrappers_secure_definer_with_pinned_search_path',
  'wrapper_owner_matches_private_registry_owner',
  'proof_verifier_invoker_with_pinned_search_path',
  'private_helpers_executable_by_reviewer_wrapper_owner',
  'count(*)=6 and bool_and(has_function_privilege',
  'service_role_can_call_registration_rpc',
  'service_role_can_call_rotation_rpc',
  'service_role_can_call_revocation_rpc',
  'exactly_one_register_rpc_overload', 'exactly_one_rotate_rpc_overload',
  'exactly_one_revoke_rpc_overload', 'service_role_cannot_bootstrap_first_reviewer',
  'service_role_cannot_directly_mutate_reviewer_keys',
  'service_role_cannot_directly_mutate_reviewer_events'
]) assert(preflight.includes(required), 'preflight missing API/private-registry security check: ' + required);
assert(!/vault\./i.test(preflight), 'preflight must not assume Vault can protect secrets from service_role');
assert(migration.includes("secret_hex text not null check (secret_hex ~ '^[0-9a-f]{64}$')"),
  'proof-key registry must validate and store a 32-byte lowercase hex key');
assert(!/vault\.decrypted_secrets|vault_secret_name/i.test(migration),
  'HMAC verifier must not rely on Vault because service_role can read Vault secrets');
assert(preflight.includes('service_role_cannot_read_proof_key_registry'),
  'preflight must verify service_role cannot read the private proof-key registry');

assert(parity.includes('private.narmada_x_build_rpc_proof_frame'));
assert.strictEqual((parity.match(/'hmac-key-v1'/g) || []).length, 3, 'SQL helper parity must cover all operations');
assert(runbook.includes('NARMADA_X_RPC_HMAC_KEYS_JSON'));
assert(runbook.includes('Rotation'));
assert(runbook.includes('Do not apply the migration'));
assert(directCallNegative.includes('set local role service_role'));
assert.strictEqual((directCallNegative.match(/Invalid reviewer RPC proof frame/g) || []).length, 3,
  'direct service_role negative test must assert proof-frame rejection for all three RPCs');
assert.strictEqual((directCallNegative.match(/SECURITY FAILURE:/g) || []).length, 3,
  'direct service_role negative test must fail if any RPC accepts missing proof');
for (const scenario of ['wrong_mac', 'altered_argument', 'stale_timestamp', 'future_timestamp', 'replayed_proof_uuid', 'retired_key', 'unknown_key']) {
  assert(negativeCases.includes("'" + scenario + "'"), 'staging negative SQL must cover ' + scenario);
}
assert(negativeCases.includes('set local role service_role'), 'negative SQL must invoke RPC as service_role');
assert(negativeCases.includes('rollback;'), 'negative SQL must roll back its replay fixture and all test work');
assert(negativeCases.includes('decode(proof_secret,\'hex\')') && !negativeCases.includes('decrypted_secret'),
  'negative SQL must use the declared proof_secret alias when computing test MACs');
assert(negativeCases.includes('nx_hmac_negative_baseline'), 'negative SQL must assert no reviewer state/event writes');
assert(negativeCases.includes("status='RETIRED'"), 'staging negative SQL must temporarily exercise retired proof-key rejection');
assert(negativeCases.includes("'narmada-x-unknown-test-key'"), 'staging negative SQL must exercise unknown proof-key rejection');
assert(negativeCases.includes('SECURITY FAILURE: unknown HMAC proof key was accepted'), 'staging negative SQL must actually invoke the unknown-key RPC case');
assert(negativeCases.includes('PASS: unknown HMAC proof key rejected'), 'staging negative SQL must assert the expected unknown-key rejection');
assert(negativeCases.includes("status='ACTIVE', retired_at=null"), 'staging negative SQL must restore the key before final assertions');
assert.strictEqual((negativeCases.match(/^do \$\$/gm) || []).length,
  (negativeCases.match(/^\$\$;$/gm) || []).length,
  'staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(!/^do \$(?=\s*$)/m.test(negativeCases) && !/^\$;$/m.test(negativeCases),
  'staging negative SQL must not contain malformed single-dollar delimiters');
assert(registerRotateNegative.includes('register rejects altered signed argument'), 'staging SQL must verify register argument binding');
assert(registerRotateNegative.includes('rotate rejects altered signed argument'), 'staging SQL must verify rotate argument binding');
assert(registerRotateNegative.includes('altered register/rotate calls made no persistent reviewer or proof-use writes'), 'register/rotate negative SQL must assert rollback invariants');
assert(registerRotateNegative.includes('rollback;'), 'register/rotate negative SQL must roll back all test work');
assert.strictEqual((registerRotateNegative.match(/^do \\$\\$/gm) || []).length,
  (registerRotateNegative.match(/^\\$\\$;$/gm) || []).length,
  'register/rotate staging negative SQL must have balanced PostgreSQL dollar-quoted blocks');
assert(registerRotateNegative.includes("'register',k.key_id,a.issued_at"), 'register fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("'rotate',k.key_id,a.issued_at"), 'rotate fixture must use the database canonical frame helper');
assert(registerRotateNegative.includes("set local role service_role"), 'register/rotate negative calls must execute under service_role');
assert(registerRotateNegative.includes("grant select on nx_register_hmac_fixture,nx_rotate_hmac_fixture to service_role"), 'fixtures must explicitly grant only SELECT to service_role');
assert(!registerRotateNegative.includes('select *, encode(extensions.hmac(proof_frame,decode(secret_hex'),
  'temporary service_role fixtures must not expose the HMAC secret');

console.log('Reviewer RPC HMAC migration security invariants: PASS');
