# Narmada X Command Register

Last updated: 2026-12-29  
HMAC base branch / PR #55: `security/narmada-x-reviewer-rpc-hmac-proof-ci` (Draft/Open/Unmerged; HEAD `0f0dbd22785153132082bd3311bf6c1ee94ad898`)  
Owner-only capability follow-up / PR #61: `fix/narmada-x-owner-only-registrar-grants` (Draft/Open/Unmerged; latest HEAD `6db9f6a21be3bbcf6d6c1452d0ad665869adceed`; CI-tested code commit `fa0136dacc690683209346b9ae0d6f445cbb0457`). No merge or deployment.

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
- CI for `e10b889` completed with all three workflows failing at the same static assertion (`preflight must remain strictly read-only`); all preceding smoke-suite checks passed. Root cause: the test regex treated the SQL privilege string literal `'DELETE'` as an executable DELETE statement. Commit `79389c9` fixes the test by removing SQL string literals before checking write-command tokens. Commit `45c8889` completed all three workflows successfully: Backend Smoke Test run 439, Backend Checks run 169, ABPAS Diagnostics run 161. The smoke suite now also includes a Node-only canonical RPC proof frame encoder/test. CI for code commit `0557805` (runs 443, 173, 165) completed with all three failing at the new NFC test: its input was over-escaped and therefore not decomposed Unicode. Commit `908d1c6` fixes the test input; follow-up commits bind HMAC key version and issue timestamp into the frame. CI for `c130c21` exposed a test-source syntax error caused by literal escaped line separators; commit `e81f3a1` fixes it. CI for `7c478cb` failed in Backend Checks, ABPAS Diagnostics, and Backend Smoke Test at the NFC assertion: the fixture used a literal backslash-u sequence, not decomposed Unicode. Commit `a282981` corrected that fixture, but all three workflows then failed at line 51 because the assertion expected `/timestamp/` while the encoder correctly emitted `canonical UTC ISO-8601`. Commit `226dcccf` updates only that assertion to match the actual validation message. Commit `226dcccf` corrected the timestamp assertion; all three workflows then passed (Backend Checks run 52229078964, ABPAS Diagnostics run 52229079213, Backend Smoke Test run 52229078979). A subsequent parity review found Node Buffer could silently replace unpaired UTF-16 surrogates and PostgreSQL text rejects NUL. Commit `51668b1` now rejects NUL and malformed surrogate sequences before UTF-8 framing; commits `50ae400`/`3b36d67` add negative tests, including a literal NUL escape. CI run set 52229173830/52229173844/52229173797 was started for code commit `50ae400`, before the follow-up correction to the NUL fixture; both completed code workflows failed because that older test source still encoded a literal backslash-u sequence. The corrected one-backslash `\\u0000` source is in commit `3b36d67`; `ba0859c` additionally confirms valid supplementary Unicode pairs remain accepted. All three workflows passed for `ba0859c` (runs `52229243507`, `52229243516`, `52229243521`) and again for Security Register commit `11bbf29` (runs `52229272795`, `52229272868`, `52229272849`). Follow-up commit `0f9c839` adds schema-driven assertions that every revoke/register/rotate argument changes the frame and that every required argument is rejected when omitted; its CI remains pending. No SQL was run against Supabase and no project configuration or secret was changed.
- Next engineering task: confirm CI on `18c2cff`/`7c478cb`; then then review exact PostgreSQL canonical framing and constant-time comparison feasibility before adding any SQL verifier. The Node encoder is intentionally isolated. Obtain target-project grant/extension metadata with the read-only preflight, then validate Node/SQL parity and HMAC in an isolated non-production database. Implement register/rotate/revoke only after secret isolation, fixed-length comparison, replay, rotation, and fail-closed behavior are demonstrated. Do not claim independent database Ed25519 verification.
- Live DB action requires separate explicit approval and a verified target project.


## 2026-12-28 — Signed reviewer RPC input integrity

- Review of `backend/supabase-reviewer-key-store.js` found `trim().slice(max)` could silently alter a value after its Ed25519 envelope had been verified. That creates a mismatch between the reviewer's signed intent and the value persisted by the RPC.
- Added `backend/reviewer-key-text.js` and applied strict non-mutating validation in the Supabase key store and the registration/rotation/revocation signature verifiers. It rejects NUL, malformed surrogate sequences, non-NFC text, leading/trailing whitespace for identifiers/reasons, and UTF-8 byte-limit overflow. PEM text is bounded but preserved byte-for-byte, including a final newline. Event UUIDs now require canonical lowercase v4.
- Regression tests added for each verifier and store. CI is pending for the latest branch head. This closes the application-side lossy-normalization path; the future database proof verifier must independently apply matching byte-level rules, and no PostgreSQL parity is claimed.
- No SQL or Supabase project configuration was changed; no merge or deployment occurred.

- CI for the first strict-input implementation exposed one missed legacy `trim().slice()` helper in `revokeReviewerKey()`; registration and rotation already used the shared validator. Commit `fdda442` replaces the remaining revocation cleaner. The regression suite had stopped at this assertion, so later new assertions and verifier tests still require a fresh full run. Do not infer success from the earlier `a1863aef` CI run, which predates this strict-input change.

- The next CI run (`fdda442`; Backend Checks run `52229791457`, ABPAS Diagnostics `52229791479`, Backend Smoke `52229791514`) exposed a test-contract mismatch: strict validator correctly reported `revokedBy must be a non-empty string`, while the existing test expected `/required/`. Commit `768bebf` adjusts the shared validator message to preserve the established required-field error contract; this is wording-only and does not weaken validation. Re-run all workflows on the latest head before accepting the strict-input change.

- Additional security review found revocation authorization did not check the actor key's `validFrom`/`validUntil`, unlike registration and rotation. Commit `54e744d` now requires an active, enabled, `canRevokeKeys` signer whose validity interval includes the current time; `126b693` tests expired and not-yet-valid signers. The canonical RPC frame also rejected JS-invalid Unicode but allowed year `0000`, which PostgreSQL timestamp semantics cannot represent as an ordinary AD year; `cfb0202` rejects year zero and `79cd93e` tests it.
- Latest code head `79cd93e` has three CI workflows queued: Backend Checks run `52229912259`, ABPAS Diagnostics `52229912204`, Backend Smoke Test `52229912200`. Prior strict-input fixes passed all three on `1147cf0` (runs `52229864665`, `52229864643`, `52229864631`), but that run predates the revocation-validity and year-zero changes. No PostgreSQL encoder, HMAC secret, migration, live DB execution, merge, or deployment has been performed.

- A further parity test caught that standard PEM exports may end in LF/CRLF. The proof-frame encoder originally rejected every trailing newline, despite the key store preserving exact PEM bytes. Commits `4fa1b17`/`31f21f7` permit exactly one terminal LF or CRLF for PEM fields while rejecting leading or extra trailing whitespace; `8f33be7`/`9b5ada7` add LF/CRLF frame-binding tests. The shared signed-input validator was aligned with the same PEM rule in `385eba4`/`c561cfa`; store and registration/rotation verifier tests reject leading PEM whitespace (`cf64a05`, `b297cf2`, `47d4cc6`). An earlier CI attempt at `c0eeaf5` failed because the shared validator's newline escape was over-escaped; `c561cfa` fixes the actual LF/CRLF detection. Latest head CI remains in progress/queued; do not mark this fixed until all three latest workflows pass.

- CI on `4d81f5e` failed because `canonicalField()` retained an older unconditional trim check before its PEM-specific terminal-newline branch, so the new LF/CRLF test still failed. Commit `d286a6f` removes that duplicate check; PEM-specific validation is now the sole whitespace gate for PEM fields. Latest code CI runs are queued: Backend Checks `52230228042`, Backend Smoke Test `52230227991`, ABPAS Diagnostics `52230227968`.

- Added `supabase/diagnostics/narmada-x-rpc-proof-frame-vectors.sql`: a read-only SQL CTE that computes byte-length-prefixed UTF-8 frames for revoke/register/rotate and compares them to independently generated expected hex vectors. `backend/reviewer-rpc-proof-frame-sql-test.js` checks the Node encoder against those same vectors and statically asserts the SQL script remains read-only; it is registered in `backend/package.json` smoke. CI for SQL artifact commit `57db25e` passed Backend Checks (`52230363268`) and ABPAS Diagnostics (`52230363274`), and Backend Smoke Test (`52230363306`) passed. The new test's inclusion in the full smoke command is being checked on commit `6707561` (runs `52230405518`, `52230405622`, `52230405651`, queued). This is a reproducible parity harness, not evidence the SQL has been executed on the target Supabase project.


## 2026-12-28 — CR-A47: staging HMAC negative-test harness

- Reconfirmed PR #55 remains Draft/open and targets `feature/village-identity-registry`; it is not merged. Added `supabase/diagnostics/narmada-x-reviewer-rpc-hmac-negative-cases.sql` for disposable staging only: wrong MAC, altered argument, stale/future proof timestamps, replayed proof UUID, service_role invocation, and rollback/state-count assertions. The replay fixture and all test work are enclosed in a transaction ending in ROLLBACK.
- Added static CI guards in `backend/reviewer-rpc-hmac-migration-test.js` and documented execution order in `docs/narmada-x-reviewer-rpc-hmac-operations.md`. Latest branch head: `a29c9f3c08de23b98e566d523c52f105795bd2ca`; all three checks were still queued/in progress at the time of this entry.
- No Supabase connection or staging target was identified/authorized, so no SQL was executed. No migration applied, HMAC key provisioned, bootstrap performed, merge, or deployment occurred. Next: confirm CI passes; identify and explicitly scope a disposable staging project; run read-only preflight and parity diagnostics, then the negative cases. Never run this script on production.

- Follow-up CI verification: latest head `e3ab96a131cb50971fd0788a4a2903124856b17a` completed all three workflows successfully (Backend Checks, ABPAS Diagnostics, Backend Smoke Test). This confirms static/application CI only; it does not execute PostgreSQL diagnostics or prove live Vault grants, HMAC verification, or rollback behavior.


## 2026-12-28 — CR-A48: retired HMAC proof-key negative case

- Independent review of PR #55 found that the staging harness covered wrong MAC, altered arguments, stale/future timestamps, replay, and direct no-proof calls, but omitted a retired proof-key case despite the runbook requirement.
- Added a transactional staging-only case that temporarily marks the single active test key RETIRED, invokes the revoke RPC as `service_role`, asserts the exact inactive-key rejection, then restores ACTIVE metadata before final state-count checks. The outer transaction still ends in ROLLBACK. Added static CI guards for scenario presence and key restoration.
- This is a source/test improvement only. It has not been executed against PostgreSQL; no staging target was identified or authorized. No Vault secret, migration, reviewer record, or production state was changed.
- Re-run PR #55 CI and keep live staging validation as the next gate.


## 2026-12-28 — CR-A48: retired-key negative test and SQL syntax guard
- Extended the staging matrix with an unknown proof-key case. It uses a deliberately nonexistent proof-key ID and expects the database verifier to reject the key before MAC comparison; the direct-call test separately covers missing proof fields. CI for the resulting latest code head is queued (three workflows); no live SQL execution has occurred.

- Independent review of the staging HMAC negative-test script found malformed single-dollar PL/pgSQL block delimiters in the newly added retired-key scenario. Corrected all five DO blocks to balanced double-dollar delimiters.
- The retired-key scenario now exercises a temporarily RETIRED proof-key row inside the disposable staging transaction, expects the database verifier to reject it as inactive, restores the row before final assertions, and relies on the outer ROLLBACK as the final safety net.
- Added static CI assertions for the retired-key path, restoration, balanced dollar-quoted blocks, and rejection of malformed single-dollar delimiters. Latest branch head: c77f29e0110bb64d161de55387962f3c0977f711. No workflow run was yet visible at register update time.
- No SQL was executed, no HMAC key or Supabase configuration was changed, and no merge/deployment occurred. Live staging validation and High-risk closure remain blocked on an explicitly identified and authorized disposable staging project.


## 2026-12-28 — CR-A49: HMAC key-map hardening and executable unknown-key negative case
- Re-checked PR #55 CI on code head `8182f6b2284fa5a4edab6196edd9ff22c8b945b2`: both `backend-checks` runs and `smoke` completed successfully. The PR subsequently received docs-only commits, so those checks were not attributed to the docs head.
- Source review added an own-property check before reading the configured active HMAC key, preventing inherited JavaScript object properties from being treated as configured key material; added a regression test for `toString` as an inherited property.
- Found a staging test coverage gap: the `unknown_key` fixture was created and excluded from the general loop, but no RPC invocation actually tested it. Added an explicit `service_role` RPC invocation expecting inactive/unknown-key rejection and strengthened the static CI guard to require that invocation and expected rejection.
- These changes are source/test-only. SQL remains unexecuted; no staging target or authorization has been supplied. No Vault secret, migration, reviewer record, merge, or deployment was changed. Re-check CI on the new code head before relying on these additions.


## 2026-12-28 — CR-A50: unknown-key SQL execution and CI repair
- PR #55 CI on code head `ffec25933eb82273b2a5e34c3bf129dada237cff` failed: the staging negative SQL had malformed single-dollar delimiters in the newly added unknown-key and final assertion DO blocks. The static balance guard exposed this defect; it was not a PostgreSQL runtime test.
- Repaired both malformed blocks to `DO $$ ... $$;` and locally counted six opening and six closing dollar-quoted blocks, with zero malformed single-dollar delimiters.
- Latest code head `91ada97f1f1350385d20beb97ac81fe08b0f99ab` now has all three CI checks successful: two `backend-checks` and `smoke`.
- Independent source review also rechecked the Node/SQL proof-frame domain separator, UTF-8 length-prefix encoding, UTC millisecond timestamp representation, operation-specific field order, and three committed parity vectors. These are static/vector checks only; no PostgreSQL execution occurred.
- No staging database identified or authorized; no migration, secret provisioning, bootstrap, merge, or deployment performed. Live Vault isolation and SQL execution remain open gates.


## 2026-12-28 — CR-A51: remove unsafe Supabase Vault dependency from HMAC proof key boundary

- Independent review of current Supabase security guidance found that Vault grants `service_role` SELECT and DELETE on `vault.secrets` and `vault.decrypted_secrets` by default; Supabase states those grants cannot be reliably revoked because the objects are owned/granted by `supabase_admin`. This means storing the HMAC key in Vault would not protect it from a compromised `service_role` credential. Reference: https://supabase.com/kb/troubleshooting/revoking-privileges-on-storage-pg_cron-vault-and-extension-objects-has-no-effect-916576.
- Reworked the un-applied migration to store the 32-byte lowercase hex HMAC key in `private.narmada_x_rpc_proof_keys.secret_hex`, with a strict 64-hex check; the SECURITY DEFINER lifecycle RPCs read the key only through the private registry. Removed Vault dependency from the verifier.
- Updated read-only preflight to assert `service_role` cannot read or mutate the private proof-key registry. Updated disposable-staging negative tests to build test MACs from that registry and updated operations runbook; it now explicitly treats SQL provisioning/query history as sensitive.
- Residual boundary: private registry storage protects against API `service_role` access only if the private-schema/table grants are verified. Database owner/privileged operator compromise remains out of scope; key material is stored as raw hex in the private database table, not Vault-encrypted. This is not live validation.
- Latest branch head at this register update: pending fresh CI. No staging target authorized; no key provisioned, migration applied, reviewer bootstrap, merge, or deployment performed.


## 2026-12-28 — CR-A52: CI confirmation and HMAC runbook consistency

- Latest PR #55 head before this register entry had all three CI checks completed successfully: two `backend-checks` and one `smoke`. The subsequent runbook-only edit clarifies the single key-provisioning step and changes rotation order to insert the new registry key before switching server instances, retaining the old key through rollout/rollback. CI must be checked again for the final docs head.
- Independent source review confirmed the HMAC verifier is SECURITY INVOKER, called from SECURITY DEFINER reviewer lifecycle RPCs with pinned empty search paths; private helper EXECUTE is revoked from API roles; proof-use ledger blocks UPDATE/DELETE and uses a unique event UUID for replay prevention; the private key registry denies `service_role` table access in migration grants and preflight checks.
- No live PostgreSQL execution, privilege proof, SQL/Node parity run, staging negative tests, key provisioning, migration, bootstrap, merge, or deployment. PR #55 remains draft and High risk remains open.


## 2026-12-28 — CR-A53: reviewer SECURITY DEFINER owner-context preflight

- Extended read-only HMAC preflight to verify all three reviewer lifecycle wrappers are SECURITY DEFINER, pin an empty search_path, share one trusted owner, and match the owner of both private HMAC registries. It also verifies the proof verifier is SECURITY INVOKER with an empty search_path and a non-API owner. Added static CI guards for all three outputs.
- This closes a source-review observability gap: effective function owner and definer context must be verified on the target database, not inferred from migration source alone. No database was queried and no runtime ownership claim is made.


## 2026-12-28 — CR-A54: staging negative-test secret alias corrected

- Fresh source review found a concrete SQL diagnostic defect: the HMAC negative-test CTE exposed the staging secret as `proof_secret`, while its MAC expression referenced undefined `decrypted_secret`. This would stop the staging test before its negative cases ran.
- Corrected the expression to use `proof_secret` in commit `8787cfb326511dd23e6819ddcb8a8a068943ef06`; no secret is selected into the temporary fixture output or printed.
- Added a static CI assertion that requires the declared alias and rejects the stale identifier in commit `b3911b9fa1a09b2bbf02d44e11fa09cd1ca6bfdf`.
- On code commit `8787cfb326511dd23e6819ddcb8a8a068943ef06`, Backend Checks and Backend Smoke Test passed; ABPAS Diagnostics was still running at the last poll. No workflow run was yet visible for the subsequent static-guard commit `b3911b9fa1a09b2bbf02d44e11fa09cd1ca6bfdf`.
- PR #55 description corrected to document private-table key storage rather than the removed Vault design. PR remains Draft/Open. No staging SQL, migration, secret provisioning, merge, or deployment occurred.


## 2026-12-28 — CR-A55: verify SECURITY DEFINER owners can execute private proof helpers

- Independent source review found a target-database preflight gap: checking wrapper ownership against private registry table ownership did not explicitly prove the wrapper's effective owner can EXECUTE the private frame-builder and HMAC-verifier functions after API-role EXECUTE is revoked.
- Added read-only preflight field `private_helpers_executable_by_reviewer_wrapper_owner`, checking both private helper EXECUTE privileges for each lifecycle wrapper owner; added a static CI guard. Commits: preflight `26078e0af331da95768bbdd9b4672b43880de3c9`, static guard `165ea8ea9d29633ee4caf2a818f97fb4b2aabbc3`.
- This is improved runtime observability/fail-closed deployment validation, not evidence the target DB passes. No PostgreSQL database was queried. Fresh CI for the latest code head was not yet visible at register update time.
- PR #55 remains Draft/Open and unmerged. No migration, key provisioning, staging execution, bootstrap, deployment, or ingestion occurred.


## 2026-12-28 — CR-A56: CI confirmation for private-helper privilege preflight

- All three CI workflows completed successfully on code head `165ea8ea9d29633ee4caf2a818f97fb4b2aabbc3`: Backend Checks, ABPAS Diagnostics, and Backend Smoke Test. Backend Checks log explicitly reports `Reviewer RPC HMAC migration security invariants: PASS`, `Reviewer RPC PostgreSQL parity vector tests: PASS`, and reviewer key store tests PASS.
- The subsequent commits `7f59e2b5f3b0a58959e0d74385a5c6764a335ac4` and `bc5695751da5b49f09ccb7df86b3fe4e96941aad` only update Command/Security Registers; no code changed after the tested code head.
- These are repository/CI static and Node tests. They do not execute PostgreSQL, prove target database owners/grants, or validate staging negative cases. No migration or key provisioning occurred.


## 2026-12-28 — CR-A57: preflight checks service_role EXECUTE on all lifecycle RPCs

- Independent review found the read-only HMAC preflight asserted that service_role can EXECUTE the revoke RPC but did not explicitly assert the same expected permission for register and rotate. Added `service_role_can_call_registration_rpc` and `service_role_can_call_rotation_rpc` alongside the existing revocation check; all three are now required by the static migration test.
- Preflight change commit: `f8e6f3f8e2c35716520446293f4fb812449ec211`; static guard commit: `eabda22dca5d0ad27f95895ca6ce19b9c032e550`.
- CI runs were visible for preflight commit `f8e6f3f...` and still in progress at last poll; no run was yet visible for the later static-guard commit. Do not claim the latest head passed CI until checked.
- Source/preflight coverage only. No database queried, migration applied, HMAC key provisioned, reviewer bootstrap, merge, or deployment.


## 2026-12-28 — CR-A58: CR-A57 preflight CI result

- The three workflows completed successfully on preflight code commit `f8e6f3f8e2c35716520446293f4fb812449ec211`: Backend Checks, Backend Smoke Test, and ABPAS Diagnostics. This confirms the SQL preflight change compiles through repository checks.
- Static guard commit `eabda22dca5d0ad27f95895ca6ce19b9c032e550` and later register-only commits are newer; no workflow run was visible for the static-guard commit at last check. Do not claim latest branch head has full CI confirmation.


## 2026-12-28 — CR-A59: register/rotate HMAC argument-binding negative tests

- Independent review found the existing detailed wrong-MAC, altered-argument, stale/future timestamp, replay, retired-key, and unknown-key negative matrix exercised the revoke RPC; register/rotate were only covered for direct calls with missing proof. Added a staging-only SQL diagnostic that computes valid MACs for register and rotate fixtures, changes the signed reason at invocation, and requires PostgreSQL to reject both with the invalid-proof-signature error before actor authorization.
- The new diagnostic snapshots reviewer-key, event, and proof-use counts and asserts no persistent writes. Temporary fixtures intentionally omit the HMAC secret from their selected columns before granting service_role SELECT. The entire test is wrapped in ROLLBACK.
- Added static CI guards for both altered-argument cases, rollback assertions, and absence of the old secret-exposure pattern in temporary fixture output.
- Diagnostic commit: 9593f83a4b7d61e84896147fcd745fc3baf318f4; secret-exposure correction: 7d10f4b1ccaceedbeddac7e9a29af5ab2294a205; static guard: 3e02033e7bc5166720c86740d0899f5186995a33; regex/static guard correction: 5e48a9992e8c320ac03163c86286666809dd7304.
- CI on diagnostic and secret-exposure commits passed all three workflows. The first static-guard commit had CI queued/in progress; latest corrected guard requires CI confirmation. SQL has not been executed against any database; this is unexecuted staging test coverage only.


## 2026-12-28 — CR-A60: corrected static guard and final CI confirmation

- The first static-guard commit 3e02033 failed CI because its secret-exposure regex was over-escaped. Replaced it with a direct assertion against the exact unsafe fixture projection string; this was a test-guard defect, not an application or SQL migration defect.
- All three workflows passed on corrected code commit 5e48a9992e8c320ac03163c86286666809dd7304: Backend Checks, Backend Smoke Test, and ABPAS Diagnostics. Backend Checks log confirms `Reviewer RPC HMAC migration security invariants: PASS`, reviewer-key store tests, Node proof-frame tests, and PostgreSQL parity-vector fixture tests.
- Documentation-only register commits followed. No source code changed after the CI-tested code commit. No live PostgreSQL execution, migration, key provisioning, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A61: register/rotate SQL test guard correction and CI

- Added static assertions that the new register/rotate staging SQL uses the database proof-frame helper for each operation, runs the RPC calls as service_role, grants only fixture SELECT, and has balanced PostgreSQL dollar-quoted blocks.
- First CI run failed because the new static assertion expected the helper operation literal on the same line as the function name; the SQL correctly places it on the next line. Corrected the assertion to check the actual operation/key/timestamp tuple. This was a test assertion false-negative, not an HMAC SQL failure.
- Corrected code commit `e17fad3204f62ab7f4e25b8c3c8b647de1ccd9bc` passed all three workflows: Backend Checks, ABPAS Diagnostics, Backend Smoke Test. Backend Checks log confirms canonical proof frame tests, PostgreSQL parity vector tests, and HMAC migration security invariants PASS.
- No SQL was executed against a database. No migration, key provisioning, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A62/CR-A63: HMAC staging preflight completeness and runbook audit

- CR-A62: Source review found `private_helpers_executable_by_reviewer_wrapper_owner` used `bool_and` over only existing wrapper/helper pairs. Hardened it to require exactly six rows (3 reviewer lifecycle wrappers × 2 private helpers) as well as every EXECUTE check true. This prevents a missing helper/wrapper pair from being silently omitted from this specific aggregate check.
- Added a static CI guard requiring the six-row completeness condition.
- Code commit `792f9c423907d55bef8dda7a4c301d12062572c4` passed all three workflows: Backend Checks, ABPAS Diagnostics, Backend Smoke Test. Backend Checks logs confirm canonical proof frame tests, PostgreSQL parity-vector tests, and HMAC migration security invariants PASS.
- CR-A63: Corrected HMAC operations runbook provisioning sequence numbering (1–5) and added explicit altered-argument valid-MAC coverage for register, rotate, and revoke.
- Staging SQL review: register/rotate fixtures grant service_role SELECT only and do not project secret_hex into fixture tables; negative calls run under service_role; invalid MAC cases are expected to fail before actor lookup; proof-use/reviewer/event baselines are asserted; outer transaction ends in ROLLBACK. These are source-level observations, not execution evidence.
- No staging database was identified or queried. No migration, key provisioning, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A64: SQL/Node Unicode NFC canonicalization parity

- Independent source review found Node proof-frame builder rejects non-NFC Unicode strings, but PostgreSQL `narmada_x_encode_rpc_field` previously accepted them. This could produce distinct frames for canonically equivalent text if a caller bypassed Node-side canonicalization while possessing the HMAC signing capability.
- Changed the SQL field encoder to reject non-NFC text using PostgreSQL `normalize(..., NFC)`, matching Node behavior. Added a static regression assertion.
- Initial test run exposed a malformed dollar-quote delimiter in the edited SQL function; corrected it before final validation. Final corrected code commit `1348a6a6067d1eb31e52d00acff5d643a72ce7f8` passed Backend Checks, ABPAS Diagnostics, and Backend Smoke Test. Backend Checks log confirms canonical proof frame tests, PostgreSQL parity-vector fixture tests, and HMAC migration security invariants PASS.
- No PostgreSQL instance was used to execute the changed PL/pgSQL function. SQL runtime compatibility and NFC rejection behavior remain to be confirmed on authorized staging.


## 2026-12-28 — CR-A65: PostgreSQL proof-frame UTF-8 bounds and timestamp canonicalization

- Source audit found PostgreSQL's canonical frame helper did not independently enforce Node's per-field UTF-8 byte limits or exact operation-specific argument counts. Added per-operation byte-limit arrays for register/rotate/revoke, cardinality checks, and UTF-8 octet-length enforcement before framing.
- SQL now rejects non-finite proof timestamps, sub-millisecond precision, and timestamps outside the four-digit ISO year range; registration/rotation validity timestamps must also be finite and millisecond-precise. The canonical UTC proof timestamp is required to encode to exactly 24 UTF-8 bytes.
- Added static migration regression assertions for all three operation schemas, byte bounds, argument counts, and timestamp checks. Source-level change only; PostgreSQL has not executed this migration or proved live Node/SQL parity.
- Latest source/test commits: migration `5ef453f19b07b99460923bbd1f490305f03e5984`; static test `cf74ac8fc02380efa8bdfd8b82defba7df2f8cf3`. Fresh CI has not yet been observed for these commits.
- No staging project identified/authorized, no database preflight or SQL diagnostic execution, no HMAC secret provisioning, migration application, reviewer bootstrap, merge, or deployment. High risk remains open/unvalidated.


## 2026-12-28 — CR-A66: SQL migration structure and CI regression corrections

- CI exposed two defects in the initial CR-A65 edit sequence: a static test string had invalid JavaScript quoting, and an editing pass left a duplicated/orphaned SQL helper tail. Both were corrected; the migration now has exactly one frame builder, one proof verifier, one each of register/rotate/revoke wrappers, three verifier invocations, and balanced eight PL/pgSQL opening/closing delimiters.
- Corrected test assertion uses a double-quoted JavaScript literal for the embedded SQL UTF-8 expression. Earlier failed runs are retained as failed intermediate validation, not hidden or described as passes.
- Corrected source commit: `fd5f78857e408b3541f7b6f6f609e10a32d300e6`. CI on this exact source commit was queued/in progress at register update time; final outcome must be checked before claiming CI success.
- No live PostgreSQL execution, staging validation, HMAC key provisioning, migration application, reviewer bootstrap, merge, or deployment. High risk remains open/unvalidated.

## 2026-12-28 — CR-A67: CR-A65/66 corrected-source CI confirmation

- After removing the orphaned duplicated helper tail, all three workflows passed on source commit `fd5f78857e408b3541f7b6f6f609e10a32d300e6`: Backend Checks, ABPAS Diagnostics, and Backend Smoke Test. The run logs confirm the complete backend smoke test command succeeded; earlier intermediate failures remain recorded under CR-A66.
- Final source structure check: exactly one PostgreSQL frame builder, one HMAC verifier, one each of the three lifecycle wrappers, exactly three lifecycle verifier invocations, and eight balanced PL/pgSQL dollar-quoted blocks. The static migration security test passed as part of all three workflows.
- Subsequent commits only update the Command Register and Security Register; no source code changed after `fd5f788`. PR #55 remains Draft/Open and unmerged. CI is repository-level evidence only; PostgreSQL runtime/parity/staging validation is still outstanding.
- No staging DB access, secret provisioning, migration application, reviewer bootstrap, merge, or deployment occurred. High risk remains open/unvalidated.

## 2026-12-28 — CR-A68: Clean HMAC migration rebuild, SQL/Node schema parity and CI

- Deeper source audit found the in-branch HMAC migration had accumulated duplicated Register/Rotate RPC definitions and orphaned fragments during prior edits; the earlier CR-A66/CR-A67 structural summary was therefore not reliable for that intermediate branch state. Restored the known clean migration baseline from source commit `1348a6a6067d1eb31e52d00acff5d643a72ce7f8` and reapplied the reviewed changes as one clean migration.
- Final migration structure at source commit `1b32601d1b85b5113cc4f164f1ee5c7e6b817585`: exactly one frame builder, one HMAC verifier, exactly one each of register/rotate/revoke wrappers, exactly three lifecycle verifier calls, and eight balanced PL/pgSQL dollar-quoted blocks.
- SQL frame builder now enforces operation-specific exact argument counts and UTF-8 byte limits. Proof issue timestamp rejects non-finite values, sub-millisecond precision and out-of-range ISO years. Registration/rotation validity timestamps reject non-finite values, sub-millisecond precision and years outside 0001–9999. All lifecycle event UUIDs are constrained to canonical UUID v4 format, matching Node validation.
- Restored static migration test from clean baseline and added regression checks for byte limits, argument counts, timestamp canonicalization, UUID v4 and unique lifecycle wrapper definitions. Test source commit `b26b6a241073c9451b63c6ad9a533bd2fdd530cf`.
- All three CI workflows passed on `b26b6a241073c9451b63c6ad9a533bd2fdd530cf`: Backend Checks, Backend Smoke Test and ABPAS Diagnostics. Backend Checks includes static migration invariants and backend smoke tests; the other workflows also completed successfully.
- CI is source/static evidence only. No PostgreSQL migration execution, live SQL/Node parity, staging preflight, negative SQL diagnostics, secret provisioning, reviewer bootstrap, merge or deployment occurred. PR #55 remains Draft/Open. High risk remains unvalidated until authorized staging verification.

## 2026-12-28 — CR-A69: PR #46 and PR #52 reconciliation into PR #55

- With explicit user approval, reconciled PR #46 LGD identity consistency checks and PR #52 durable reviewer runtime into the existing PR #55 HMAC-protected reviewer lifecycle branch. Combined source commit validated by CI: `2fa9377cfd3eb3eef3ef4b7b6856a259f3772596`.
- Integrated strict record-to-mapping checks for district, tehsil and village LGD codes plus normalized official village name; added regression cases for blank/missing/malformed/mismatched identity fields. Preserved the existing active/revoked reviewer validity fixtures rather than replacing them with older PR #46 test fixtures.
- Integrated admin-protected Narmada X review/status routes, durable Supabase reviewer-key lookup, awaited durable audit insertion, fail-closed 503 on audit-write failure, insert-only audit store, and migration `202612280005_narmada_x_audit_events.sql`. Kept HMAC proof migration `202612280006_narmada_x_reviewer_rpc_hmac_proof.sql` and all existing lifecycle tests intact.
- Migration tree is now ordered 001–006 with exactly one Narmada X audit table migration. PR #48's older overlapping `202612270001_narmada_x_audit_events.sql` was not copied or applied.
- First CI attempt exposed an obsolete synthetic payload in `supabase-backed-village-identity-test.js`; updated it to the complete LGD field schema. Final CI on `2fa9377` passed Backend Checks (run `52286571683`), Backend Smoke Test (`52286571671`), and ABPAS Diagnostics (`52286571674`).
- PR #55 remains Draft/Open and unmerged. PR #46, #48 and #52 were not closed. No staging database was accessed; no SQL migration, HMAC secret, reviewer bootstrap, production deployment, or merge was performed. Staging PostgreSQL runtime/negative tests remain the next critical blocker.


## 2026-12-28 — Current PR #55 command/status snapshot (authoritative)

- Active integration branch for this workstream: `security/narmada-x-reviewer-rpc-hmac-proof-ci`; PR #55 is Draft/Open, unmerged, based on PR #45 head `414e7a1d5022367d257de100d8bf4452628ba2e9`.
- Current documentation HEAD: `b402a55c0462a55ceb3ebe27e0958c4930be9ef2`; underlying code HEAD: `541a47607b36c3acd7e68268e5832c12ced0d955`.
- Reconciled into this branch: PR #46 fail-closed LGD identity matching (district, tehsil, village LGD codes and official village name); PR #52 durable reviewer route/key registry/audit integration and migration `202612280005_narmada_x_audit_events.sql`; PR #55 database HMAC RPC proof boundary and migration `202612280006_narmada_x_reviewer_rpc_proof.sql`.
- Migration sequence represented by this branch: `202612280001` through `202612280006`. Do not apply PR #48's duplicate audit migration `202612270001_narmada_x_audit_events.sql` together with migration `005`.
- CI on reviewed HEAD: Backend Checks, Backend Smoke Test, ABPAS Diagnostics — **3/3 PASS**. CI does not execute the Supabase SQL diagnostics or establish live database behavior.
- **Remaining finite gate:** disposable staging project identification and explicit authorization; read-only preflight; approved staging migration execution; Node/SQL parity; HMAC positive/negative tests; role/grant isolation; append-only audit and rollback validation. No staging target is currently verified/authorized.
- No live database operation, HMAC key provisioning, reviewer bootstrap, merge, or deployment was performed in this documentation update.
- This snapshot supersedes earlier statements in this file that describe HMAC as design-only or list only migrations `001–004`; those entries remain as historical chronology.


## 2026-12-29 — Owner-only reviewer capability boundary

- Owner policy decision: `canRegisterKeys=true` is not delegable by a registrar; only the database owner/operator may grant or remove it.
- Follow-up branch `fix/narmada-x-owner-only-registrar-grants` created from PR #55 head `0f0dbd22785153132082bd3311bf6c1ee94ad898`.
- Added Node verifier guard, API-store fail-closed guard, PostgreSQL HMAC-RPC authorization checks, and an operator-only SECURITY INVOKER capability-change function with immutable lifecycle event.
- Added API/store/migration static regression coverage and read-only preflight for postgres-only EXECUTE.
- Tests/CI are pending. No migration applied, no database write, no secret provisioned, no merge, and no deployment. PR #55 remains Draft/Open/Unmerged.


- CI evidence for follow-up head `fa0136dacc690683209346b9ae0d6f445cbb0457`: Backend Checks run 373, Backend Smoke Test run 647, and ABPAS Diagnostics run 364 all completed successfully. The first CI attempt found a stale capability-tamper assertion; it was corrected, and the full rerun passed.
- Remaining gates: migration 006 is unapplied; live PostgreSQL grants/function ownership, SQL-operator identity, transactional event behavior, and staging direct-RPC negative tests are still pending. No merge, deployment, HMAC secret provisioning, reviewer bootstrap, or database write.
