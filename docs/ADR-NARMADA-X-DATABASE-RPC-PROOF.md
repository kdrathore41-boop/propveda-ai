# ADR: Database-side proof for reviewer-key administration RPCs

Date: 2026-12-28  
Status: Proposed; not implemented  
Scope: reviewer-key register, rotate, and revoke RPCs

## Context

The API verifies an Ed25519 authorization envelope before calling Supabase. The database RPCs independently check the actor's current registry status and capability, but the RPC arguments do not prove that the API verified the Ed25519 envelope. Because `service_role` can execute these RPCs, a holder of that credential alone can currently call them with spoofed actor fields.

PostgreSQL's documented `pgcrypto` module provides HMAC, but HMAC is not Ed25519 and must not be described as independent reviewer-signature verification. Supabase installs extensions under the `extensions` schema by default in hosted projects; actual target-project availability and function grants must be verified before implementation.

## Decision direction

Evaluate a second, server-issued HMAC-SHA-256 proof as a narrow defense against **service-role credential compromise alone**:

1. The API first verifies the original Ed25519 envelope against the current durable reviewer registry. Invalid, expired, revoked, or unauthorized envelopes never reach the store.
2. Only after successful Ed25519 verification, the API/store computes an HMAC proof over a versioned, canonical, length-prefixed UTF-8 representation of the complete RPC operation and every security-relevant argument. Bind the operation name, schema version, actor reviewer/key IDs, target reviewer/key IDs, public key, validity interval, capability flags, reason, timestamp, and every event UUID. Rotation binds both event UUIDs.
3. The HMAC secret is a separate high-entropy secret held by the server and in a non-Data-API private database schema. It must not be in source control, RPC arguments, API responses, logs, or a table readable by `service_role`. The database verification function reads it only under a tightly scoped `SECURITY DEFINER` function.
4. The database recomputes the HMAC over its own canonical representation of the actual RPC arguments and rejects missing, malformed, stale, or mismatched proofs before changing any key or writing any event.
5. Compare fixed-length MAC bytes without early exit. Use unique event UUIDs and transactional inserts for replay protection; enforce the short issue-time window in the database as well as the API.
6. Support explicit key identifiers and a documented overlap/rotation procedure. Fail closed if the active HMAC key is missing, duplicated, expired, or unavailable.

This is an additional service-to-database authorization boundary, **not** proof that PostgreSQL verified the reviewer's Ed25519 signature. It protects against a leaked `service_role` credential only while the separate HMAC secret and application process remain uncompromised.

## Mandatory pre-implementation checks

- Verify the target Supabase project's PostgreSQL version, `pgcrypto` installation/schema, and exact callable signature for `extensions.hmac`.
- Verify that the private schema is not exposed through the Data API and that `service_role`, `anon`, and `authenticated` cannot read the HMAC key table or call helper functions.
- Confirm the migration owner and `SECURITY DEFINER` search path; schema-qualify every object.
- Specify one canonical field framing algorithm and test byte-for-byte parity between Node and PostgreSQL, including Unicode, empty strings, delimiters, booleans, timestamps, and null rejection.
- Verify fixed-length constant-time MAC comparison, HMAC key rotation, replay behavior, transaction rollback, and failure behavior when the key is unavailable.
- Keep the original Ed25519 verification mandatory in the API; never let a valid HMAC become a substitute for reviewer authorization.

## Threat boundaries and residual risks

| Threat | Expected result |
|---|---|
| Stolen `service_role` credential only | Cannot forge a valid HMAC proof; direct register/rotate/revoke RPC calls fail. |
| Invalid or revoked reviewer envelope | API rejects before HMAC generation. |
| Replay of a previously valid proof | Short database time window plus unique event IDs and transactional writes reject it. |
| Application process or HMAC secret compromise | Not prevented; revoke/rotate both credentials and review the full audit trail. |
| Database owner/superuser compromise | Not prevented; outside this control's boundary. |
| HMAC proof accepted | Means the trusted server issued a proof after its Ed25519 check; does not mean PostgreSQL independently checked Ed25519. |

## Rollout constraints

Do not apply a migration, provision the HMAC secret, enable reviewer administration, bootstrap a reviewer, merge, or deploy as part of this design record. Implementation must be a separately reviewed change with unit, static SQL, and non-production live database tests. Keep the existing high-severity risk open until those tests and the target-project permission review pass.
