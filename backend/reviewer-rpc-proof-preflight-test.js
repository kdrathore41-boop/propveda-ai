'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-rpc-proof-preflight.sql'), 'utf8');
const executable = sql.replace(/--[^\n]*/g, '').toLowerCase();

assert(executable.includes("current_setting('server_version')"), 'preflight must report PostgreSQL version');
assert(executable.includes("e.extname = 'pgcrypto'"), 'preflight must inspect pgcrypto installation');
assert(executable.includes("p.proname = 'hmac'"), 'preflight must inspect actual HMAC function signatures');
assert(executable.includes("has_schema_privilege('service_role'"), 'preflight must inspect service_role schema access');
assert(executable.includes("vault.decrypted_secrets"), 'preflight must inspect Vault privilege exposure without reading secrets');
assert(executable.includes("has_function_privilege('service_role'"), 'preflight must inspect RPC/helper execute grants');
assert(executable.includes("n.nspname = 'private'"), 'preflight must inspect private-schema relation privileges');

assert(!/\b(create|alter|drop|insert|update|delete|grant|revoke|truncate)\b/i.test(executable),
  'preflight must remain strictly read-only');
assert(!/select\s+.*(decrypted_secret|secret_value|secret)\s+from\s+vault/i.test(executable),
  'preflight must never read Vault secret contents');

console.log('Reviewer RPC proof preflight SQL safety checks: PASS');
