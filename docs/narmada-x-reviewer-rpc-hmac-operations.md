# Narmada X reviewer RPC HMAC proof key operations

## Security boundary

The Ed25519 reviewer signature remains the human/reviewer authorization. The HMAC proof is a second, server-to-database control: it binds the exact RPC operation and all arguments, and lets PostgreSQL reject direct `service_role` RPC calls that do not possess the separate HMAC key.

The same 32-byte HMAC key must be present in the trusted application runtime and Supabase Vault. A leaked `service_role` API key alone must not reveal this key. A compromised application runtime that can read both credentials can still sign proofs; this mechanism is not a substitute for protecting the server environment.

## One-time provisioning (after the migration is separately approved)

1. Generate a cryptographically random 32-byte key and represent it as exactly 64 lowercase hexadecimal characters. Do not generate it in a source file, commit it, paste it into an issue, or place it in application logs.
2. In Supabase Vault, create a secret whose name is `narmada_x_rpc_hmac_<key-id>`, for example `narmada_x_rpc_hmac_hmac-key-v1`. Store only the 64-character hex value as the secret.
3. In the trusted server environment, set:
   - `NARMADA_X_RPC_HMAC_KEYS_JSON` to a JSON object mapping the key ID to the same 64-character hex value.
   - `NARMADA_X_RPC_HMAC_ACTIVE_KEY_ID` to that key ID.
   Never expose either variable to browser code, logs, public diagnostics, or API responses.
4. Using the privileged Supabase SQL Editor, insert only the non-secret metadata row:
   ```sql
   insert into private.narmada_x_rpc_proof_keys
     (key_id, vault_secret_name, status, valid_from, valid_until)
   values
     ('hmac-key-v1', 'narmada_x_rpc_hmac_hmac-key-v1', 'ACTIVE',
      now() - interval '1 minute', now() + interval '365 days');
   ```
5. Run `supabase/diagnostics/narmada-x-rpc-hmac-preflight.sql`. Confirm Vault and both private registries exist, pgcrypto is in `extensions`, `vault` and `private` are not exposed through PostgREST, `service_role` cannot use or call the private schema, cannot directly mutate reviewer keys/events, cannot invoke first-reviewer bootstrap, cannot read or delete Vault secrets, and each reviewer lifecycle RPC has exactly one overload. Do not proceed if any check is false.
6. Run `supabase/diagnostics/narmada-x-rpc-proof-frame-helper-parity.sql`. All three operation rows must return `matches = true`.

## Rotation

1. Create a new independent 32-byte key and Vault secret using a new key ID.
2. Add the new key to the server JSON map, set the active key ID to the new ID, and deploy the server configuration.
3. Insert a new ACTIVE metadata row for the new Vault secret. Keep the previous row ACTIVE during the deployment overlap.
4. After all server instances use the new key and at least the five-minute proof acceptance window has elapsed, mark the old row RETIRED and set `retired_at = now()`. Then remove the old value from server environment configuration and delete the old Vault secret under the approved key-retention procedure.
5. Confirm the preflight and negative tests again.

## Required negative tests before production

- missing/unknown/retired HMAC key;
- malformed, incorrect, or altered-argument MAC;
- proof older than five minutes or more than 30 seconds in the future;
- replay of a previously consumed event UUID;
- direct invocation of each SECURITY DEFINER RPC with service_role but without a valid HMAC proof;
- service_role cannot access the private schema or execute its helper functions;
- Vault and private schemas are not exposed by PostgREST;
- all RPC state and event writes roll back if proof verification fails.

No key is bootstrapped by migrations. Do not apply the migration or provision a live key without separate approval.
