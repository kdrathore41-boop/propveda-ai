# Narmada X reviewer RPC HMAC proof key operations

## Security boundary

The Ed25519 reviewer signature remains the human/reviewer authorization. The HMAC proof is a second, server-to-database control: it binds the exact RPC operation and all arguments, and lets PostgreSQL reject direct `service_role` RPC calls that do not possess the separate HMAC key.

The same 32-byte HMAC key must be present in the trusted application runtime and the locked `private.narmada_x_rpc_proof_keys` registry. **Do not store this key in Supabase Vault:** Supabase grants `service_role` `SELECT` and `DELETE` on Vault secrets by default, and those grants cannot reliably be revoked. The private registry is not exposed to API roles; its key material is readable only by its database owner/privileged operators and the SECURITY DEFINER RPC owner. A compromised database-owner/privileged-operator account or application runtime remains outside this control's protection.

## One-time provisioning (after the migration is separately approved)

1. Generate a cryptographically random 32-byte key and represent it as exactly 64 lowercase hexadecimal characters. Do not generate it in a source file, commit it, paste it into an issue, or place it in application logs.
2. In the trusted server environment, set:
   - `NARMADA_X_RPC_HMAC_KEYS_JSON` to a JSON object mapping the key ID to the same 64-character hex value.
   - `NARMADA_X_RPC_HMAC_ACTIVE_KEY_ID` to that key ID.
   Never expose either variable to browser code, logs, public diagnostics, or API responses.
3. Using a controlled privileged SQL operator session, insert the secret into the private registry. Do not place it in a migration, repository, issue, or application logs. Treat SQL session/query history as sensitive because it may contain the literal. The registry row is protected from `service_role` by private-schema and table grants; database owners/privileged operators remain trusted:
   ```sql
   insert into private.narmada_x_rpc_proof_keys
     (key_id, secret_hex, status, valid_from, valid_until)
   values
     ('hmac-key-v1', '<64-lowercase-hex-secret>', 'ACTIVE',
      now() - interval '1 minute', now() + interval '365 days');
   ```
4. Run `supabase/diagnostics/narmada-x-rpc-hmac-preflight.sql`. Confirm both private registries exist, pgcrypto is in `extensions`, `private` is not exposed through PostgREST, `service_role` cannot use or call the private schema, cannot read or mutate the proof-key registry, cannot directly mutate reviewer keys/events, cannot invoke first-reviewer bootstrap, and each reviewer lifecycle RPC has exactly one overload. Do not proceed if any check is false.
5. Run `supabase/diagnostics/narmada-x-rpc-proof-frame-helper-parity.sql`. All three operation rows must return `matches = true`.

## Rotation

1. Create a new independent 32-byte key using a new key ID.
2. Insert a new ACTIVE private-registry row containing the new key. Keep the previous row ACTIVE; do not retire it yet.
3. Add the new key to the server JSON map, set the active key ID to the new ID, and deploy the server configuration. The previous key remains valid during rollout and rollback.
4. After all server instances use the new key and at least the five-minute proof acceptance window has elapsed, mark the old row RETIRED and set `retired_at = now()`. Then remove the old value from server environment configuration and securely retire the old registry key material under the approved key-retention procedure.
5. Confirm the preflight and negative tests again.

## Required negative tests before production

- missing/unknown/retired HMAC key;
- malformed, incorrect, or altered-argument MAC;
- proof older than five minutes or more than 30 seconds in the future;
- replay of a previously consumed event UUID;
- direct invocation of each SECURITY DEFINER RPC with service_role but without a valid HMAC proof;
- altered-argument valid-MAC tests for register, rotate, and revoke;
- service_role cannot access the private schema or execute its helper functions;
- The private schema is not exposed by PostgREST;
- all RPC state and event writes roll back if proof verification fails.

No key is bootstrapped by migrations. Do not apply the migration or provision a live key without separate approval.


## Owner-only reviewer capability grants (2026-12-29)

The ordinary signed reviewer-registration API must never grant `canRegisterKeys=true`. The Node verifier and store reject that request, and the database HMAC-protected registration RPC independently rejects it. A registrar may grant `canRevokeKeys=true` only when the active registering key already has `can_revoke_keys=true`.

After migration 006 is applied and its live grants are verified, the only supported elevation path is the SQL-operator-only function:

`public.operator_set_narmada_x_reviewer_capabilities(reviewer_id, key_id, can_revoke_keys, can_register_keys, reason, event_id)`

It is SECURITY INVOKER, checks `current_user = 'postgres'`, and EXECUTE is granted only to `postgres`; it is explicitly revoked from PUBLIC, anon, authenticated, and service_role. It updates the active reviewer key and appends a `KEY_CAPABILITIES_CHANGED` lifecycle event in the same transaction. Use this only from the authenticated Supabase SQL Editor/operator session, never through PostgREST or the application API.

The migration remains unapplied until separately authorized. The read-only preflight now reports `owner_only_operator_capability_rpc`; require that check to be true before relying on the owner-only boundary. CI/static assertions do not replace live role/grant verification.


**Identity limitation:** this is an operator-role gate (`current_user = 'postgres'`), not a cryptographic binding to one named human ChatGPT/GitHub user. Anyone who has project-level SQL Editor/database-owner access may be able to act as the operator. Before using it, verify the Supabase project membership and restrict SQL Editor access to the intended owner/operator. The live role mapping has not yet been verified.


## Atomic village-identity issuance (migration 008)

Migration `202612300008_narmada_x_atomic_resolution_issuance.sql` introduces a dedicated `nx_resolution_owner` role. Before applying migrations 007 and 008 in a controlled database change window, provision this role through the trusted database operator:

```sql
create role nx_resolution_owner
  nologin noinherit nocreatedb nocreaterole noreplication nobypassrls;
```

Do not grant this role to `service_role`, `anon`, `authenticated`, or any login role. Migration 008 grants it only:
- SELECT on `public.narmada_x_reviewer_keys`, constrained by a role-specific SELECT RLS policy;
- INSERT on `public.narmada_x_audit_events`, constrained by a role-specific INSERT RLS policy.

The SECURITY DEFINER function `public.record_narmada_x_village_identity_resolution(...)` is owned by this role and executable only by `service_role`. It uses a transaction-scoped shared advisory lock derived from reviewer ID + key ID, checks the current ACTIVE/valid reviewer record, and inserts the audit row in the same transaction. The HMAC-protected revoke/rotate RPCs acquire the matching exclusive advisory lock before changing the target reviewer key. This avoids granting UPDATE solely to support row locks and serializes issuance against revocation/rotation.

The application must call this RPC for all village-identity resolution outcomes. Do not fall back to direct audit-table INSERT for VERIFIED issuance. If the RPC fails, the API must return NOT_ISSUED and must not return VERIFIED.

Migration 008 also replaces the one-time bootstrap RPC so its validity window is checked after the advisory bootstrap lock is acquired.

CI tests run only against disposable PostgreSQL. Before any live application, separately verify the role, RLS policies, effective grants, function owner, and PostgREST execute exposure in the target Supabase project. No live migration or deployment is authorized by this document.
