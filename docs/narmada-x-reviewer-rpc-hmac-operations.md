# Narmada X reviewer RPC HMAC proof key operations

## Security boundary

The Ed25519 reviewer signature remains the human/reviewer authorization. The HMAC proof is a second, server-to-database control: it binds the exact RPC operation and all arguments, and lets PostgreSQL reject direct `service_role` RPC calls that do not possess the separate HMAC key.

The same 32-byte HMAC key must be present in the trusted application runtime and the locked `private.narmada_x_rpc_proof_keys` registry. **Do not store this key in Supabase Vault:** Supabase grants `service_role` `SELECT` and `DELETE` on Vault secrets by default, and those grants cannot reliably be revoked. The private registry is not exposed to API roles; its key material is readable only by its database owner/privileged operators and the SECURITY DEFINER RPC owner. A compromised database-owner/privileged-operator account or application runtime remains outside this control's protection.

## One-time provisioning (after the migration is separately approved)

1. Generate a cryptographically random 32-byte key and represent it as exactly 64 lowercase hexadecimal characters. Do not generate it in a source file, commit it, paste it into an issue, or place it in application logs.
2. Provision the 64-character hex value into the private registry using a controlled privileged SQL operator session. Do not place it in a migration, repository, issue, or application logs. Treat the SQL session/query history as sensitive because it may contain the literal. The registry row is protected from `service_role` by private-schema and table grants; database owners/privileged operators remain trusted.
3. In the trusted server environment, set:
   - `NARMADA_X_RPC_HMAC_KEYS_JSON` to a JSON object mapping the key ID to the same 64-character hex value.
   - `NARMADA_X_RPC_HMAC_ACTIVE_KEY_ID` to that key ID.
   Never expose either variable to browser code, logs, public diagnostics, or API responses.
4. Using the privileged Supabase SQL Editor, insert the secret into the private registry through an approved privileged operator session:
   ```sql
   insert into private.narmada_x_rpc_proof_keys
     (key_id, secret_hex, status, valid_from, valid_until)
   values
     ('hmac-key-v1', '<64-lowercase-hex-secret>', 'ACTIVE',
      now() - interval '1 minute', now() + interval '365 days');
   ```
5. Run `supabase/diagnostics/narmada-x-rpc-hmac-preflight.sql`. Confirm both private registries exist, pgcrypto is in `extensions`, `private` is not exposed through PostgREST, `service_role` cannot use or call the private schema, cannot read or mutate the proof-key registry, cannot directly mutate reviewer keys/events, cannot invoke first-reviewer bootstrap, and each reviewer lifecycle RPC has exactly one overload. Do not proceed if any check is false.
6. Run `supabase/diagnostics/narmada-x-rpc-proof-frame-helper-parity.sql`. All three operation rows must return `matches = true`.

## Rotation

1. Create a new independent 32-byte key using a new key ID.
2. Add the new key to the server JSON map, set the active key ID to the new ID, and deploy the server configuration.
3. Insert a new ACTIVE private-registry row containing the new key. Keep the previous row ACTIVE during the deployment overlap.
4. After all server instances use the new key and at least the five-minute proof acceptance window has elapsed, mark the old row RETIRED and set `retired_at = now()`. Then remove the old value from server environment configuration and securely retire the old registry key material under the approved key-retention procedure.
5. Confirm the preflight and negative tests again.

## Required negative tests before production

- missing/unknown/retired HMAC key;
- malformed, incorrect, or altered-argument MAC;
- proof older than five minutes or more than 30 seconds in the future;
- replay of a previously consumed event UUID;
- direct invocation of each SECURITY DEFINER RPC with service_role but without a valid HMAC proof;
- service_role cannot access the private schema or execute its helper functions;
- The private schema is not exposed by PostgREST;
- all RPC state and event writes roll back if proof verification fails.

No key is bootstrapped by migrations. Do not apply the migration or provision a live key without separate approval.
