'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202612300009_narmada_x_core_collection_storage.sql'), 'utf8');

assert.match(migration, /create table if not exists public\.narmada_x_collection_state/i);
assert.match(migration, /enable row level security/i);
assert.match(migration, /revoke all on public\.narmada_x_collection_state from public, anon, authenticated/i);
assert.match(migration, /grant select, insert, update on public\.narmada_x_collection_state to service_role/i);
assert.match(migration, /create or replace function public\.narmada_x_commit_collections/i);
assert.match(migration, /for update/i);
assert.match(migration, /jsonb_typeof\(p_expected_versions->v_collection\) is distinct from 'number'/i);
assert.match(migration, /using errcode = '40001'/i);
assert.match(migration, /grant execute on function public\.narmada_x_commit_collections\(jsonb, jsonb\) to service_role/i);
assert.match(migration, /on conflict \(collection_name\) do nothing/i);
assert.doesNotMatch(migration, /create policy/i);

console.log('Narmada X collection storage migration guard tests: PASS');
