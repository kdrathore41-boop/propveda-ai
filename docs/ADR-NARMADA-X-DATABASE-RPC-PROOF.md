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

## Supabase-specific findings (2026-12-28)

- Supabase documents that `service_role` has `BYPASSRLS`; table grants still apply before RLS. Therefore RLS alone cannot protect the proof secret, but withholding table/schema privileges can.
- Supabase documents that `service_role` may have `SELECT` and `DELETE` privileges on `vault.secrets` and `vault.decrypted_secrets`, depending on Vault version/project grants. **Do not store this HMAC secret in Vault** for this threat model.
- Supabase documents that the `extensions` schema is not exposed through the Data API by default, but `service_role` may have schema usage. Extension function accessibility must be checked separately; do not treat a non-exposed schema as an authorization boundary.
- A private schema is not exposed by default and has no `PUBLIC` usage grant by default, but inspect actual schema/table/function grants on the target project. `service_role` must have no `USAGE` on the private schema, no `SELECT` on the secret table, and no `EXECUTE` on any helper that returns the secret or computes arbitrary caller-selected MACs.

## Canonical proof format proposal

Avoid relying on Node `JSON.stringify` versus PostgreSQL `jsonb::text` parity: their textual encodings are not guaranteed identical. Define a versioned binary frame instead. For each field in a fixed, documented order, encode a non-null UTF-8 value as a 4-byte unsigned big-endian byte length followed by its bytes; reject null, overlong values, invalid UTF-8, and values outside the operation schema. Prefix the frame with a fixed domain separator and operation/version identifier. Node and SQL must independently construct identical frames from the actual arguments. For timestamps, require UTC ISO-8601 with exactly millisecond precision, reject non-canonical input at the API boundary, and normalize/check the database timestamp at millisecond precision before framing. Compare exactly 32-byte HMAC-SHA-256 outputs using a constant-time comparison implementation whose PostgreSQL behavior is verified, not assumed.

The HMAC key should be a separately provisioned high-entropy secret stored in a private table/schema that the RPC's trusted owner can read but `service_role` cannot. The API holds a separate copy in a server-only environment variable. Do not use Supabase Vault unless a target-project privilege audit proves `service_role` cannot read or delete the relevant Vault secret; current documented defaults make Vault unsuitable as the default choice.

## Node-side frame prototype (not an active control)

A pure Node encoder now exists at `backend/reviewer-rpc-proof-frame.js`, with `backend/reviewer-rpc-proof-frame-test.js` in the backend smoke suite. It creates a deterministic length-prefixed frame with proof-key version and canonical proof issue timestamp first, followed by the three operation argument sets:

- `revoke`: reviewer, target key, actor reviewer, actor key, reason, event UUID.
- `register`: reviewer, new key, public PEM, revoke/register capabilities, validity timestamps, registrar, actor key, reason, event UUID.
- `rotate`: reviewer, old/new key IDs, new public PEM, revoke capability, validity timestamps, actor, actor key, reason, registration event UUID, retirement event UUID.

The encoder rejects missing values, NUL, malformed Unicode scalar sequences, non-NFC text, leading/trailing whitespace, over-limit UTF-8 byte lengths, noncanonical UTC millisecond timestamps (including year zero), and non-lowercase UUIDv4 values. Public-key PEM fields preserve their exact content and may carry exactly one final LF or CRLF; leading or additional trailing whitespace is rejected. The application-side Ed25519 verifiers and Supabase store now share strict non-mutating text validation so signed values are not trimmed or truncated before RPC submission. Both proof metadata fields are cryptographically intended to be bound by the future MAC; the database must enforce key validity and a short age window against its own clock. It is deliberately not wired into the Supabase store and contains no HMAC secret or MAC generation. CI passing its Node unit tests is not evidence of PostgreSQL parity or a security boundary. The database encoder, HMAC key storage/verification, constant-time comparison, and live non-production validation remain unimplemented.

## Mandatory pre-implementation checks

- Verify the target Supabase project's PostgreSQL version, `pgcrypto` installation/schema, and exact callable signature for `extensions.hmac`.
- Verify that the private schema is not exposed through the Data API and that `service_role`, `anon`, and `authenticated` cannot read the HMAC key table or call helper functions.
- Confirm the migration owner and `SECURITY DEFINER` search path; schema-qualify every object.
- Specify one canonical field framing algorithm and test byte-for-byte parity between Node and PostgreSQL, including Unicode, empty strings, delimiters, booleans, timestamps, and null rejection.
- Verify fixed-length constant-time MAC comparison, Node/SQL binary-frame parity, HMAC key rotation, replay behavior, transaction rollback, and failure behavior when the key is unavailable.
- Audit actual grants: `service_role` must not read/delete the private HMAC key row, execute any MAC-generation oracle, or access the private schema. Confirm the `SECURITY DEFINER` RPC owner can read the secret while its search path is pinned and all objects are schema-qualified.
- Keep the original Ed25519 verification mandatory in the API; never let a valid HMAC become a substitute for reviewer authorization.

## Threat boundaries and residual risks

| Threat | Expected result |
|---|---|
| Stolen `service_role` credential only | Cannot forge a valid HMAC proof or read the private key; direct register/rotate/revoke RPC calls fail, provided actual schema/table/function grants match the reviewed design. |
| Invalid or revoked reviewer envelope | API rejects before HMAC generation. |
| Replay of a previously valid proof | Short database time window plus unique event IDs and transactional writes reject it. |
| Application process or HMAC secret compromise | Not prevented; revoke/rotate both credentials and review the full audit trail. |
| Database owner/superuser compromise | Not prevented; outside this control's boundary. |
| HMAC proof accepted | Means the trusted server issued a proof after its Ed25519 check; does not mean PostgreSQL independently checked Ed25519. |

## Rollout constraints

Do not apply a migration, provision the HMAC secret, enable reviewer administration, bootstrap a reviewer, merge, or deploy as part of this design record. Implementation must be a separately reviewed change with unit, static SQL, and non-production live database tests. Keep the existing high-severity risk open until those tests and the target-project permission review pass.


## Read-only PostgreSQL frame vectors

`supabase/diagnostics/narmada-x-rpc-proof-frame-vectors.sql` contains fixed revoke/register/rotate fixtures and computes each frame with `octet_length(value)`, a four-byte big-endian length prefix, and `convert_to(value, 'UTF8')`. It returns the SQL-produced hex and a `matches` flag against independent expected vectors. The query is a read-only CTE: it creates no objects, reads no secrets, and invokes no reviewer RPC. `backend/reviewer-rpc-proof-frame-sql-test.js` verifies the Node encoder against those vectors and statically guards the SQL's read-only shape. CI validates the Node tests and SQL source only; the query still must be run by an authorized operator against the target Supabase project to establish actual PostgreSQL parity.
