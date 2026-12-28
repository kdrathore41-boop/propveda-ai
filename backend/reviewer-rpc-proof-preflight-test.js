'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'diagnostics', 'narmada-x-rpc-proof-preflight.sql'), 'utf8');
const withoutComments = sql.replace(/--[^\\n]*/g, '');
const executable = withoutComments.toLowerCase();
const withoutStringLiterals = executable.replace(/'(?:''|[^'])*'/g, "''");

assert(executable.includes("current_setting('server_version')"), 'preflight must report PostgreSQL version');
assert(executable.includes("e.extname = 'pgcrypto'"), 'preflight must inspect pgcrypto installation');
assert(executable.includes("p.proname = 'hmac'"), 'preflight must inspect actual HMAC function signatures');
assert(executable.includes("has_schema_privilege('service_role'"), 'preflight must inspect service_role schema access');
assert(executable.includes("vault.decrypted_secrets"), 'preflight must inspect Vault privilege exposure without reading secrets');
assert(executable.includes("has_function_privilege('service_role'"), 'preflight must inspect RPC/helper execute grants');
assert(executable.includes("n.nspname = 'private'"), 'preflight must inspect private-schema relation privileges');

// Ignore SQL string literals such as privilege names ('DELETE') before checking
// executable tokens. This keeps the guard strict without mistaking metadata
// inspection for a data-changing statement.
assert(!/\\b(create|alter|drop|insert|update|delete|grant|revoke|truncate)\\b/i.test(withoutStringLiterals),
  'preflight must remain strictly read-only');
assert(!/select\\s+.*(decrypted_secret|secret_value|secret)\\s+from\\s+vault/i.test(withoutStringLiterals),
  'preflight must never read Vault secret contents');

console.log('Reviewer RPC proof preflight SQL safety checks: PASS');
