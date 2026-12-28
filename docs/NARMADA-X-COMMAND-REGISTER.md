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
| `e10b889` | Make read-only preflight handle absent optional schemas without error |\n| `79389c9` | Fix preflight static test: ignore SQL string literals when detecting executable write statements; original CI failure was a false positive on privilege labels such as `DELETE` |\n| `45c8889` | Preserve the Vault secret-read guard against actual `FROM vault.secrets` / `FROM vault.decrypted_secrets` references after string-literal removal |\n| `571ce39` | Add pure Node canonical RPC proof frame encoder (no MAC, secret, or store integration) |\n| `c544d82` | Add frame tests for field binding, Unicode byte limits, canonical timestamps, UUIDs, and capability/event fields |\n| `ff623a1` | Reject noncanonical leading/trailing whitespace in frame values |\n| `0557805` | Add canonical proof frame tests to backend smoke suite |\n| `13ccc67` | Update Security Register with preflight CI evidence and Node-only prototype boundary |\n| `2974269` | Document Node-side field order and explicitly record missing PostgreSQL parity and HMAC implementation |\n| `908d1c6` | Correct NFC test to use an actual decomposed Unicode sequence; CI exposed an over-escaped test literal, not an encoder defect |\n| `45233ae` | Bind HMAC proof-key version and proof issue timestamp into canonical frame metadata |\n| `c130c21` | Test that proof-key version and issue timestamp are bound for all RPC proof frames |\n| `4149151` | Document proof metadata binding and DB-side age/key-validity enforcement requirements |\n| `e81f3a1` | Fix escaped line separators in proof metadata test; CI exposed a test-source syntax error |
| `18c2cff` | Correct canonical UTC timestamp regex so millisecond timestamps are actually recognized |
| `7c478cb` | Repair registration/rotation test fixture line breaks and PEM newline encoding discovered during independent source review |
| `a282981` | Fix NFC negative test: use an actual decomposed Unicode string; CI showed the prior escaped fixture was already NFC-normalized text |

## Commands / state

- Reviewed branch: `feature/village-identity-registry`; latest new commit in this step: `41491517e8302411aab44b173cc399e4e73894a4` (proof metadata binding documented; latest code commits `18c2cff` and `7c478cb`).
- Security Register updated to keep direct `service_role` RPC spoofing risk High and mark HMAC proof as proposed, not implemented.
- No code/runtime behavior changed in this step. No PR merge, deployment, live database migration, HMAC secret provisioning, or reviewer key bootstrap has been performed.
- Supabase migration order remains: `202612280001`, `202612280002`, `202612280003`, `202612280004`.
- Supabase documentation review found `service_role` may have Vault secret read/delete grants; do not use Vault as the default HMAC-key store. Private-schema secret storage is only a candidate pending actual target-project grants. Canonical binary frame proposal now avoids JSON serialization parity assumptions.
- Added read-only preflight SQL and static guard test to smoke suite. The SQL reports pgcrypto/HMAC signatures, Data API exposed schemas, Vault grants, private-schema grants, and current reviewer RPC execute privileges without reading secret contents or changing database state.
- CI for `e10b889` completed with all three workflows failing at the same static assertion (`preflight must remain strictly read-only`); all preceding smoke-suite checks passed. Root cause: the test regex treated the SQL privilege string literal `'DELETE'` as an executable DELETE statement. Commit `79389c9` fixes the test by removing SQL string literals before checking write-command tokens. Commit `45c8889` completed all three workflows successfully: Backend Smoke Test run 439, Backend Checks run 169, ABPAS Diagnostics run 161. The smoke suite now also includes a Node-only canonical RPC proof frame encoder/test. CI for code commit `0557805` (runs 443, 173, 165) completed with all three failing at the new NFC test: its input was over-escaped and therefore not decomposed Unicode. Commit `908d1c6` fixes the test input; follow-up commits bind HMAC key version and issue timestamp into the frame. CI for `c130c21` exposed a test-source syntax error caused by literal escaped line separators; commit `e81f3a1` fixes it. CI for `7c478cb` failed in Backend Checks, ABPAS Diagnostics, and Backend Smoke Test at the NFC assertion: the fixture used a literal backslash-u sequence, not decomposed Unicode. Commit `a282981` corrected that fixture, but all three workflows then failed at line 51 because the assertion expected `/timestamp/` while the encoder correctly emitted `canonical UTC ISO-8601`. Commit `226dcccf` updates only that assertion to match the actual validation message. Commit `226dcccf` corrected the timestamp assertion; all three workflows then passed (Backend Checks run 52229078964, ABPAS Diagnostics run 52229079213, Backend Smoke Test run 52229078979). A subsequent parity review found Node Buffer could silently replace unpaired UTF-16 surrogates and PostgreSQL text rejects NUL. Commit `51668b1` now rejects NUL and malformed surrogate sequences before UTF-8 framing; commits `50ae400`/`3b36d67` add negative tests, including a literal NUL escape. CI for the latest code commit is pending. No SQL was run against Supabase and no project configuration or secret was changed.
- Next engineering task: confirm CI on `18c2cff`/`7c478cb`; then then review exact PostgreSQL canonical framing and constant-time comparison feasibility before adding any SQL verifier. The Node encoder is intentionally isolated. Obtain target-project grant/extension metadata with the read-only preflight, then validate Node/SQL parity and HMAC in an isolated non-production database. Implement register/rotate/revoke only after secret isolation, fixed-length comparison, replay, rotation, and fail-closed behavior are demonstrated. Do not claim independent database Ed25519 verification.
- Live DB action requires separate explicit approval and a verified target project.
