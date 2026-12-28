# Narmada X Command Register

Last updated: 2026-12-28  
Active work branch: `feature/village-identity-registry`  
PR #45: Draft/Open, base `main`; no merge or deployment.

## Completed in this workstream

| Commit | Change |
|---|---|
| `0d06a48` | Durable Supabase-backed village identity resolver |
| `63da684` | Reviewer key revocation approval/security checks |
| `0f691c9` | Ed25519 registration and rotation workflows; initial CI pass |
| `15404b8` | One-time trust bootstrap migration, offline encrypted key generator, signed registrar-capability delegation, capability-preserving rotation, bootstrap guide; 3/3 CI passed |
| `3da01f2` | Serialize concurrent first-bootstrap attempts with a transaction advisory lock |
| `d910190` | Add static migration security test |
| `6d541f5` | Include bootstrap migration test in backend smoke suite |
| `25b82f0` | Document database-side reviewer RPC proof threat model and proposed HMAC boundary; design only |
| `3e4d2c0` | Refine proof design with Supabase Vault/service_role privilege findings, private-schema requirements, and canonical binary framing proposal |
| `3b384f3` | Add read-only Supabase SQL preflight for pgcrypto, Vault, schema/table/function grants, and current RPC permissions |
| `0dcc740` | Add static safety test ensuring the preflight SQL is read-only and never reads secret values |
| `9068b31` | Include RPC proof preflight safety test in backend smoke suite |
| `e10b889` | Make read-only preflight handle absent optional schemas without error |\n| `79389c9` | Fix preflight static test: ignore SQL string literals when detecting executable write statements; original CI failure was a false positive on privilege labels such as `DELETE` |\n| `45c8889` | Preserve the Vault secret-read guard against actual `FROM vault.secrets` / `FROM vault.decrypted_secrets` references after string-literal removal |

## Commands / state

- Reviewed branch: `feature/village-identity-registry`; latest new commit in this step: `45c88893bd369fb6f36f5303bd2f9b4ab4728267` (read-only preflight and Vault-read guard correction).
- Security Register updated to keep direct `service_role` RPC spoofing risk High and mark HMAC proof as proposed, not implemented.
- No code/runtime behavior changed in this step. No PR merge, deployment, live database migration, HMAC secret provisioning, or reviewer key bootstrap has been performed.
- Supabase migration order remains: `202612280001`, `202612280002`, `202612280003`, `202612280004`.
- Supabase documentation review found `service_role` may have Vault secret read/delete grants; do not use Vault as the default HMAC-key store. Private-schema secret storage is only a candidate pending actual target-project grants. Canonical binary frame proposal now avoids JSON serialization parity assumptions.
- Added read-only preflight SQL and static guard test to smoke suite. The SQL reports pgcrypto/HMAC signatures, Data API exposed schemas, Vault grants, private-schema grants, and current reviewer RPC execute privileges without reading secret contents or changing database state.
- CI for `e10b889` completed with all three workflows failing at the same static assertion (`preflight must remain strictly read-only`); all preceding smoke-suite checks passed. Root cause: the test regex treated the SQL privilege string literal `'DELETE'` as an executable DELETE statement. Commit `79389c9` fixes the test by removing SQL string literals before checking write-command tokens. Commit `79389c9` triggered three queued workflows; a follow-up hardening commit `45c8889` refined the Vault read guard before the run completed. Final CI status must be checked on the latest code head. No SQL was run against Supabase and no project configuration or secret was changed.
- Next engineering task: obtain/inspect target-project grant and extension metadata without changing production, then validate a Node/SQL binary-frame and HMAC prototype in an isolated non-production database. Implement register/rotate/revoke only after proof verification, private-key secrecy, constant-time compare, replay, rotation, and fail-closed behavior are demonstrated. Do not claim independent database Ed25519 verification.
- Live DB action requires separate explicit approval and a verified target project.
