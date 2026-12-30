'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '202612280004_narmada_x_reviewer_key_bootstrap.sql'), 'utf8');
const bootstrap = migration.slice(migration.indexOf('create or replace function public.bootstrap_narmada_x_first_reviewer'));
const finalMigration = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '202612300008_narmada_x_atomic_resolution_issuance.sql'), 'utf8');
const deployedBootstrap = finalMigration.slice(finalMigration.indexOf('create or replace function public.bootstrap_narmada_x_first_reviewer'));

assert(bootstrap.includes('pg_advisory_xact_lock(741920281)'), 'bootstrap attempts must be serialized');
assert(deployedBootstrap.indexOf('pg_advisory_xact_lock(741920281)') < deployedBootstrap.indexOf('v_now:=pg_catalog.clock_timestamp();'), 'deployed bootstrap must validate time after acquiring the advisory lock');
assert(bootstrap.includes('exists (select 1 from public.narmada_x_reviewer_keys)'), 'bootstrap must reject a populated key registry');
assert(bootstrap.includes('exists (select 1 from public.narmada_x_reviewer_key_events)'), 'bootstrap must reject a populated audit registry');
assert(bootstrap.includes("'KEY_BOOTSTRAPPED'"), 'bootstrap must write an immutable lifecycle event');
assert(bootstrap.includes('can_revoke_keys, can_register_keys'), 'bootstrap must persist explicit registrar capabilities');
assert(bootstrap.includes('from public, anon, authenticated, service_role'), 'bootstrap RPC must not be callable by application roles');
assert(!bootstrap.includes('grant execute'), 'bootstrap RPC must not grant execution to API roles');
assert(migration.includes('p_can_register_keys boolean'), 'registration RPC must accept the signed capability grant');
assert(migration.includes('coalesce(p_can_register_keys, false)'), 'registration RPC must persist the explicit capability grant');
assert(migration.includes('v_old.can_register_keys'), 'rotation must preserve registrar capability');
assert(migration.includes('v_old.can_revoke_keys'), 'rotation must preserve revocation capability');
console.log('Reviewer trust bootstrap migration safety checks: PASS');
