# Narmada X Security Register

Last reviewed: 2026-12-28  
Branch: `feature/village-identity-registry`  
Pull request: #45 (Draft/Open; not merged)

## Reviewer identity and key lifecycle

| Control | Evidence / implementation | Status |
|---|---|---|
| Ed25519 reviewer attestation | `backend/review-attestation.js`; signature tests | Implemented; CI-tested |
| Key status and validity | `backend/production-review-config-guard.js`; durable registry lookup | Implemented; CI-tested |
| Durable revocation | `backend/supabase-reviewer-key-store.js`; atomic revoke RPC + append-only event; Ed25519 actor must be ACTIVE, enabled, authorized, and currently within its key validity interval | Implemented in code/migrations; latest CI pending; live DB not validated |
| Signed key registration | `backend/reviewer-key-registration.js`; route and store; explicit capability is included in signed payload | Implemented; CI-tested |
| Atomic key rotation | `backend/reviewer-key-rotation.js`; SQL transaction creates new key and retires old key; capability inheritance | Implemented; CI-tested |
| First trust anchor | `202612280004_narmada_x_reviewer_key_bootstrap.sql`; one-time owner-only bootstrap; advisory transaction lock; append-only bootstrap event | Implemented; static test + CI passed (run 439) |
| Private-key handling | `tools/narmada-x-reviewer-keygen-offline.html`; local WebCrypto; encrypted PKCS#8 backup | Implemented; static safety test |
| Signed admin input integrity | `backend/reviewer-key-text.js`; registration/rotation/revocation verifiers and Supabase store reject NUL, malformed Unicode, non-NFC text, edge whitespace, UTF-8 byte-limit violations, and non-lowercase event UUIDs; PEM bytes are preserved | Implemented in code; CI pending |
| Append-only lifecycle events | DB mutation trigger; unique event UUID; transactional writes | Migration code present; live DB behavior not validated |

## Open security risks / gates

1. **High — privileged Supabase service-role compromise.** Registration, rotation, and revocation RPCs are executable by `service_role`. The application verifies Ed25519 envelopes, and SQL rechecks current actor state/capability, but Postgres does not independently verify the Ed25519 envelope. A stolen `service_role` credential can currently call these RPCs directly with spoofed actor fields. The mitigation remains under design in `docs/ADR-NARMADA-X-DATABASE-RPC-PROOF.md`: a server-issued HMAC-SHA-256 proof, checked by a tightly scoped database function against a secret inaccessible to API roles. A Node-only canonical frame encoder and tests now exist in `backend/reviewer-rpc-proof-frame.js`; this does not generate a MAC, access a secret, alter RPCs, or provide database verification. The database counterpart and end-to-end proof are **not implemented or tested**; it would protect against service-role credential compromise alone, not application-process/HMAC-secret or database-owner compromise. Keep this risk High and reviewer administration disabled until the separate proof boundary is implemented and independently tested.
2. **High — bootstrap has not been executed or validated against the actual Supabase schema.** Do not enable reviewer administration until migrations are applied in order and live schema/RPC permissions, constraints, event immutability, and registry reads are verified.
3. **High — first reviewer identity proof is an organizational out-of-band control.** The owner/operator must verify the reviewer and public-key fingerprint independently before running bootstrap SQL. The SQL bootstrap proves only that a database owner inserted the trust anchor; it does not prove a human identity.
4. **High — government source authorization and live access remain unverified.** No public API or office access should be assumed. Obtain documented source authority, permitted fields/purpose, credentials/access method, and evidence retention terms before connecting any live source.
5. **Medium — SQL migrations are not live-tested.** Static checks and application mocks do not prove Supabase Postgres function signatures, role grants, RLS, or transactional rollback.
6. **Medium — key generation compatibility.** Verify WebCrypto Ed25519 support on the target device/browser and test encrypted backup recovery before relying on the key. Do not send the private key/passphrase to the app or support.
7. **Medium — PostgreSQL HMAC proof feasibility remains unverified.** Supabase documents that `service_role` may have Vault secret read/delete grants, so Vault is not the default safe location for this HMAC key. A read-only preflight is now in `supabase/diagnostics/narmada-x-rpc-proof-preflight.sql`; its static safety test is in `backend/reviewer-rpc-proof-preflight-test.js` and passed all three CI workflows on commit `45c8889`. No target-project output has been collected. The Node frame encoder test is included in the smoke suite; cross-language parity remains unproven. The encoder now explicitly rejects PostgreSQL-incompatible NUL and unpaired UTF-16 surrogates rather than allowing UTF-8 replacement; negative tests and a valid supplementary-character acceptance test were added (`51668b1`, `3b36d67`, `ba0859c`). A further integrity review found the Supabase store silently trimmed/truncated signed inputs before RPC submission. This has been replaced with shared strict validation (`reviewer-key-text.js`) in the store and Ed25519 registration/rotation/revocation verifiers; public PEM bytes are preserved without trimming; exactly one terminal LF or CRLF is accepted consistently by the store, signature verifiers, and Node frame encoder, while leading/extra whitespace is rejected. UUIDs must be lowercase canonical v4. Regression tests cover whitespace, NFC, byte limits, NUL, malformed Unicode, and exact PEM preservation. CI exposed a required-field error-message compatibility assertion; commit `768bebf` restores the existing `/required/` wording without relaxing checks. The latest full CI rerun is pending. An older unconditional trim check in the Node frame encoder was removed in `d286a6f`; the PEM-specific rule now controls trailing LF/CRLF acceptance. The PostgreSQL side must independently enforce byte-length and canonicalization rules; Node checks alone do not establish database parity. Latest code/security-register CI passed all three workflows on commit `11bbf29` (runs `52229272795`, `52229272868`, `52229272849`). A follow-up test commit `0f9c839` expands field-binding and missing-argument coverage across every revoke/register/rotate RPC schema; its CI is pending. Do not treat Node input tests as PostgreSQL parity evidence. Use a separately provisioned private-schema secret store only after checking actual schema/table/function grants. Confirm `pgcrypto` schema/function access, binary-frame parity, fixed-length constant-time comparison, key rotation, and replay handling. HMAC will be a server attestation after Ed25519 validation, not database-native Ed25519 verification.

## Required before production enablement

- Review the migration diff and confirm the target Supabase project/schema.
- Implement and test the database RPC proof boundary in a separate change; keep the existing Ed25519 check mandatory.
- Apply migrations only with explicit operator authorization, in order, and preserve execution output.
- Bootstrap exactly one owner-verified Ed25519 public key; verify its fingerprint out-of-band.
- Verify key registry read, signature verification, unauthorized RPC denial, duplicate-event rollback, append-only trigger, and revoked-key fail-closed behavior in a non-production test first.
- Keep service-role credential server-only and review secret access/rotation.
- Complete source-specific legal/authorization and data-access verification.
- Record test evidence and rollback/recovery plan. Do not mark controls complete from CI alone.
