# Narmada X Security Register

Last reviewed: 2026-12-29  
HMAC base branch / PR #55: `security/narmada-x-reviewer-rpc-hmac-proof-ci` (Draft/Open/Unmerged; HEAD `0f0dbd22785153132082bd3311bf6c1ee94ad898`)  
Owner-only capability follow-up / PR #61: `fix/narmada-x-owner-only-registrar-grants` (Draft/Open/Unmerged; latest HEAD `6db9f6a21be3bbcf6d6c1452d0ad665869adceed`; CI-tested code commit `fa0136dacc690683209346b9ae0d6f445cbb0457`)

## Reviewer identity and key lifecycle

| Control | Evidence / implementation | Status |
|---|---|---|
| Ed25519 reviewer attestation | `backend/review-attestation.js`; signature tests | Implemented; CI-tested |
| Key status and validity | `backend/production-review-config-guard.js`; durable registry lookup | Implemented; CI-tested |
| Durable revocation | `backend/supabase-reviewer-key-store.js`; atomic revoke RPC + append-only event; Ed25519 actor must be ACTIVE, enabled, authorized, and currently within its key validity interval | Implemented; CI passed on code head `6707561`; live DB not validated |
| Signed key registration | `backend/reviewer-key-registration.js`; route and store; explicit capability is included in signed payload | Implemented; CI-tested |
| Atomic key rotation | `backend/reviewer-key-rotation.js`; SQL transaction creates new key and retires old key; capability inheritance | Implemented; CI-tested |
| First trust anchor | `202612280004_narmada_x_reviewer_key_bootstrap.sql`; one-time owner-only bootstrap; advisory transaction lock; append-only bootstrap event | Implemented; static test + CI passed (run 439) |
| Private-key handling | `tools/narmada-x-reviewer-keygen-offline.html`; local WebCrypto; encrypted PKCS#8 backup | Implemented; static safety test |
| Signed admin input integrity | `backend/reviewer-key-text.js`; registration/rotation/revocation verifiers and Supabase store reject NUL, malformed Unicode, non-NFC text, edge whitespace, UTF-8 byte-limit violations, and non-lowercase event UUIDs; PEM bytes are preserved with one terminal LF/CRLF allowed | Implemented; CI passed on code head `6707561` |
| Append-only lifecycle events | DB mutation trigger; unique event UUID; transactional writes | Migration code present; live DB behavior not validated |

## Open security risks / gates

1. **High — privileged Supabase service-role compromise.** Registration, rotation, and revocation RPCs are executable by `service_role`. The application verifies Ed25519 envelopes, and SQL rechecks current actor state/capability, but Postgres does not independently verify the Ed25519 envelope. A stolen `service_role` credential can currently call these RPCs directly with spoofed actor fields. The mitigation remains under design in `docs/ADR-NARMADA-X-DATABASE-RPC-PROOF.md`: a server-issued HMAC-SHA-256 proof, checked by a tightly scoped database function against a secret inaccessible to API roles. A Node-only canonical frame encoder and tests now exist in `backend/reviewer-rpc-proof-frame.js`; this does not generate a MAC, access a secret, alter RPCs, or provide database verification. The database HMAC verifier and end-to-end proof are **not implemented or tested**; it would protect against service-role credential compromise alone, not application-process/HMAC-secret or database-owner compromise. Keep this risk High and reviewer administration disabled until the separate proof boundary is implemented and independently tested.
2. **High — bootstrap has not been executed or validated against the actual Supabase schema.** Do not enable reviewer administration until migrations are applied in order and live schema/RPC permissions, constraints, event immutability, and registry reads are verified.
3. **High — first reviewer identity proof is an organizational out-of-band control.** The owner/operator must verify the reviewer and public-key fingerprint independently before running bootstrap SQL. The SQL bootstrap proves only that a database owner inserted the trust anchor; it does not prove a human identity.
4. **High — government source authorization and live access remain unverified.** No public API or office access should be assumed. Obtain documented source authority, permitted fields/purpose, credentials/access method, and evidence retention terms before connecting any live source.
5. **Medium — SQL migrations are not live-tested.** Static checks and application mocks do not prove Supabase Postgres function signatures, role grants, RLS, or transactional rollback.
6. **Medium — key generation compatibility.** Verify WebCrypto Ed25519 support on the target device/browser and test encrypted backup recovery before relying on the key. Do not send the private key/passphrase to the app or support.
7. **Medium — PostgreSQL HMAC proof feasibility remains unverified.** Supabase documents that `service_role` may have Vault secret read/delete grants, so Vault is not the default safe location for this HMAC key. A read-only preflight is now in `supabase/diagnostics/narmada-x-rpc-proof-preflight.sql`; its static safety test is in `backend/reviewer-rpc-proof-preflight-test.js` and passed all three CI workflows on commit `45c8889`. No target-project output has been collected. The Node frame encoder and read-only SQL vector test are both included in the smoke suite. A SQL CTE parity harness exists at `supabase/diagnostics/narmada-x-rpc-proof-frame-vectors.sql`, with Node expected-vector and read-only static tests in `backend/reviewer-rpc-proof-frame-sql-test.js`. All three workflows passed on code head `6707561` (Backend Checks `52230405518`, Backend Smoke Test `52230405622`, ABPAS Diagnostics `52230405651`). Cross-language parity remains unproven until the read-only SQL vector query is executed against the target Supabase PostgreSQL instance. The encoder now explicitly rejects PostgreSQL-incompatible NUL and unpaired UTF-16 surrogates rather than allowing UTF-8 replacement; negative tests and a valid supplementary-character acceptance test were added (`51668b1`, `3b36d67`, `ba0859c`). A further integrity review found the Supabase store silently trimmed/truncated signed inputs before RPC submission. This has been replaced with shared strict validation (`reviewer-key-text.js`) in the store and Ed25519 registration/rotation/revocation verifiers; public PEM bytes are preserved without trimming; exactly one terminal LF or CRLF is accepted consistently by the store, signature verifiers, and Node frame encoder, while leading/extra whitespace is rejected. UUIDs must be lowercase canonical v4. Regression tests cover whitespace, NFC, byte limits, NUL, malformed Unicode, and exact PEM preservation. CI exposed a required-field error-message compatibility assertion; commit `768bebf` restores the existing `/required/` wording without relaxing checks. An older unconditional trim check in the Node frame encoder was removed in `d286a6f`; the PEM-specific rule now controls trailing LF/CRLF acceptance. The complete latest code suite, including the SQL parity vector static test, passed on `6707561`. The PostgreSQL side must independently enforce byte-length and canonicalization rules; Node checks alone do not establish database parity. Earlier code/security-register CI passed all three workflows on `11bbf29`; follow-up coverage and hardening are now included in the successful `6707561` run set. Do not treat Node input tests as PostgreSQL parity evidence. Use a separately provisioned private-schema secret store only after checking actual schema/table/function grants. Confirm `pgcrypto` schema/function access, binary-frame parity, fixed-length constant-time comparison, key rotation, and replay handling. HMAC will be a server attestation after Ed25519 validation, not database-native Ed25519 verification.

## Required before production enablement

- Review the migration diff and confirm the target Supabase project/schema.
- Implement and test the database RPC proof boundary in a separate change; keep the existing Ed25519 check mandatory.
- Apply migrations only with explicit operator authorization, in order, and preserve execution output.
- Bootstrap exactly one owner-verified Ed25519 public key; verify its fingerprint out-of-band.
- Verify key registry read, signature verification, unauthorized RPC denial, duplicate-event rollback, append-only trigger, and revoked-key fail-closed behavior in a non-production test first.
- Keep service-role credential server-only and review secret access/rotation.
- Complete source-specific legal/authorization and data-access verification.
- Record test evidence and rollback/recovery plan. Do not mark controls complete from CI alone.


## 2026-12-28 — HMAC RPC proof boundary implementation status (supersedes earlier design-only wording)

- The HMAC proof boundary is now implemented in the PR #55 branch migration `202612280006_narmada_x_reviewer_rpc_hmac_proof.sql`: PostgreSQL verifies the HMAC for register/rotate/revoke, checks active proof-key metadata and time window, consumes proof UUIDs transactionally, and keeps helper/registry objects private. The Node store signs each lifecycle RPC and fails closed when key configuration is missing or malformed. This is an additional server-to-database control; Ed25519 reviewer signature verification remains mandatory in the application layer.
- Static migration, grant, overload, Vault isolation, proof-frame, and CI guards are present. A new disposable-staging diagnostic now covers wrong MAC, altered argument, stale/future timestamp, replay, service_role invocation, and rollback invariants. These are test artifacts only; they are not live execution evidence.
- **Unresolved High risk:** no target Supabase preflight output, SQL/Node live parity output, live HMAC negative-test output, or demonstrated Vault grant isolation has been collected. The HMAC key has not been provisioned. Migration remains unapplied. Do not mark the control validated or enable reviewer administration.
- Latest recorded branch head at CR-A47: `a29c9f3c08de23b98e566d523c52f105795bd2ca`; CI was queued/in progress. PR #55 remains Draft/open and unmerged. No staging/production SQL, key provisioning, bootstrap, merge, or deployment performed.
- Next evidence gate: CI pass on latest head; explicit identification and authorization of a disposable staging project; read-only preflight; SQL/Node frame parity; staging negative tests; capture outputs and verify no permanent test rows or reviewer-state changes. Production remains out of scope.

- CI follow-up on code head `e3ab96a131cb50971fd0788a4a2903124856b17a`: Backend Checks, ABPAS Diagnostics, and Backend Smoke Test all completed successfully. This validates repository CI/static assertions only. No SQL was executed and all live database/Vault isolation risks remain open.


## 2026-12-28 — CR-A48: retired proof-key rejection coverage
- The staging negative matrix now also includes an unknown proof-key ID, alongside missing-proof direct calls and retired-key rejection. This remains unexecuted staging test coverage, not live validation.

- Added a staging-only negative case that temporarily marks the single test HMAC proof key RETIRED, verifies the lifecycle RPC rejects it with the inactive-key error, restores its metadata row, and rolls the entire test transaction back.
- Independent review found malformed dollar-quote delimiters in the staging diagnostic; these were corrected and a static CI guard now checks balanced PostgreSQL DO blocks and rejects malformed single-dollar delimiters.
- This is source-level hardening only. No staging database execution, Vault permission evidence, SQL/Node live parity output, or end-to-end HMAC validation has been collected. High risk remains open; do not enable reviewer administration or mark the boundary validated.
- Latest branch head at this update: c77f29e0110bb64d161de55387962f3c0977f711. No migration, secret provisioning, bootstrap, merge, or deployment occurred.


## 2026-12-28 — CR-A49: active HMAC key lookup and unknown-key test correction
- Defense-in-depth: Node now requires the configured active proof-key ID to be an own property of the parsed key map before reading its secret. A regression test rejects inherited names such as `toString`; this is hardening, not evidence of a previously demonstrated bypass.
- Corrected a test coverage defect: the staging SQL had generated an `unknown_key` fixture but did not invoke the lifecycle RPC with it. Added an explicit `service_role` call and assertion that the unknown key is rejected as inactive; the static CI test now guards for both invocation and expected rejection.
- CI passed on earlier code head `8182f6b2284fa5a4edab6196edd9ff22c8b945b2` (two backend checks and smoke). The CR-A49 code changes have a newer head and require fresh CI; do not infer their pass status from the earlier run.
- No live SQL execution, staging preflight, Vault isolation verification, or Node/SQL runtime parity evidence exists. High risk remains open. No secrets, migration, reviewer registry state, merge, or deployment were touched.


## 2026-12-28 — CR-A50: staging SQL delimiter defect corrected; CI green
- A failed CI run exposed malformed single-dollar PL/pgSQL delimiters in the unknown-key negative case and final assertion block. Both were corrected; the staging diagnostic now has six balanced `DO $$` blocks and no malformed single-dollar delimiters.
- All three checks pass on code head `91ada97f1f1350385d20beb97ac81fe08b0f99ab`: both backend-check jobs and smoke. This confirms repository tests/static guards only.
- Reviewed Node/SQL frame construction for shared domain string, UTF-8 octet-length prefix, UTC timestamp at millisecond precision, and argument ordering for revoke/register/rotate. The three Node/SQL fixture vectors match in repository tests; no live PostgreSQL parity run has occurred.
- High risk remains open until a disposable staging project is explicitly identified and authorized, followed by read-only preflight, Vault access isolation evidence, live parity, negative SQL execution, and rollback/no-state-change assertions. No secret, database, migration, merge, or deployment action taken.


## 2026-12-28 — CR-A51: Supabase Vault grant issue and HMAC key isolation redesign

- High-risk design flaw identified in the earlier PR #55 implementation: Supabase's current guidance states Vault grants `service_role` SELECT and DELETE on `vault.secrets` and `vault.decrypted_secrets` by default, and these grants cannot reliably be revoked because Vault objects are owned/granted by `supabase_admin`. Therefore a Vault-held HMAC key would be readable by a compromised `service_role` credential, defeating the intended protection. Source: https://supabase.com/kb/troubleshooting/revoking-privileges-on-storage-pg_cron-vault-and-extension-objects-has-no-effect-916576.
- The unapplied migration now stores the HMAC key as 64 lowercase hex characters in `private.narmada_x_rpc_proof_keys.secret_hex`; private schema and table privileges are revoked from API roles. SECURITY DEFINER lifecycle RPCs verify against this private registry. Preflight checks that `service_role` cannot read or mutate the key registry. Staging negative SQL, static migration guard, and operations runbook were updated accordingly.
- Important residual risk: this design stores the key as raw hex in the private PostgreSQL table; it is not Vault-encrypted. It is intended to protect against `service_role` credential compromise, not database-owner, privileged-operator, or database-host compromise. The operator provisioning channel and SQL query history must be treated as sensitive. If this residual risk is unacceptable, pause and redesign with an external KMS/HSM or other secret boundary before provisioning.
- Status remains **High / unvalidated** until the disposable staging project is explicitly authorized, read-only preflight confirms private schema/table isolation and function ownership, SQL/Node frame parity runs on PostgreSQL, and all negative tests/rollback assertions pass. No HMAC key provisioned, migration applied, bootstrap, merge, or deployment occurred.


## 2026-12-28 — CR-A52: CI and source review update

- CI on commit `617564d431b3a2727c7afa22fdfa1e5369f74d1c` completed successfully: both `backend-checks` jobs and `smoke` succeeded. A subsequent runbook-only edit corrected duplicate provisioning instructions and made rotation safer (new key registry row first; then switch application key; retire old key only after overlap). Re-check CI at the final head.
- Source review: reviewer RPC wrappers are SECURITY DEFINER with empty search paths; internal proof verifier is SECURITY INVOKER and invoked within the definer context; private helper execution is revoked from API roles; proof-use replay ledger has a unique event UUID and UPDATE/DELETE prevention trigger; migration revokes API-role access to the private key registry.
- Evidence is source review only. PostgreSQL runtime behavior, function ownership, effective grants, SQL/Node parity, and negative-case rollback remain unvalidated. Keep High risk open. No key provisioned, migration applied, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A53: verify SECURITY DEFINER owner and invocation context

- Added preflight assertions for all three public reviewer lifecycle RPCs: SECURITY DEFINER, empty pinned search_path, single shared owner, and owner equality with the private HMAC key and replay registries. Added a check that the proof verifier is SECURITY INVOKER with pinned empty search_path and a non-API owner. CI static guards require these checks to remain present.
- These are target-database runtime assertions, not evidence that they have passed. PostgreSQL execution, actual effective owner/grants, SQL/Node parity, and negative rollback tests remain pending. High risk remains open; no key provisioning, migration application, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A54: negative-test SQL alias defect and correction

- Source review identified an undefined identifier in the staging HMAC negative-test fixture: `decrypted_secret` was referenced although the CTE column is `proof_secret`. Corrected the expression and added a static CI guard requiring the correct alias and forbidding the stale one.
- This was a test-script correctness defect, not evidence of a bypass in the HMAC verifier. The negative SQL remains staging-only and has not been executed against PostgreSQL.
- Backend Checks and Backend Smoke Test passed for the SQL fix commit; ABPAS Diagnostics was still in progress at last poll. The later static-guard commit has no visible workflow run yet. Do not attribute prior CI results to the later head.
- High risk remains open/unvalidated. No staging database, HMAC key, migration, reviewer state, merge, or deployment changed.


## 2026-12-28 — CR-A55: private HMAC helper execution privilege preflight

- Added a read-only target-database assertion that every reviewer lifecycle wrapper owner can EXECUTE both private proof-frame and HMAC-verification helpers. This supplements wrapper/table ownership and SECURITY DEFINER/search_path checks; otherwise a correctly owned wrapper could still fail closed if helper EXECUTE privileges were absent.
- Added a static CI guard for the new assertion. This is a source/preflight improvement only; no live database privilege result exists and no SQL was executed.
- Latest code head at update: `165ea8ea9d29633ee4caf2a818f97fb4b2aabbc3`; fresh CI not yet visible. High risk remains open/unvalidated. No secret provisioning, migration application, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A56: HMAC preflight code CI passed

- Backend Checks, ABPAS Diagnostics, and Backend Smoke Test all passed on code head `165ea8ea9d29633ee4caf2a818f97fb4b2aabbc3`. Backend Checks logs confirm HMAC migration invariants, Node proof-frame tests, PostgreSQL parity-vector fixture tests, and reviewer-key store tests passed.
- Register-only commits followed; no source code changed after the tested head. This remains CI/static evidence only: no PostgreSQL database execution, actual function-owner/grant proof, or staging negative-case run has occurred.
- High risk remains open/unvalidated. No key, migration, reviewer bootstrap, merge, or deployment action was performed.


## 2026-12-28 — CR-A57: lifecycle RPC service_role grants included in preflight

- Added explicit read-only preflight checks that service_role has EXECUTE on register and rotate RPCs, matching the existing revocation permission check. This makes the intended API permission model observable for all three lifecycle RPCs rather than only one. Static CI guard now requires all three result columns.
- Commits: preflight `f8e6f3f8e2c35716520446293f4fb812449ec211`; static guard `eabda22dca5d0ad27f95895ca6ce19b9c032e550`.
- No live database was queried; checks have not been run against staging. CI for preflight commit was still in progress at last poll; latest static-guard head requires fresh CI confirmation. High risk remains open/unvalidated.


## 2026-12-28 — CR-A58: CI status for lifecycle EXECUTE preflight

- All three CI workflows passed for the preflight SQL code commit `f8e6f3f8e2c35716520446293f4fb812449ec211`. This is static/repository evidence only, not a target-database permission result.
- The following static-guard commit `eabda22dca5d0ad27f95895ca6ce19b9c032e550` has no visible CI run yet. Latest branch head must not be marked CI-green until that guard and subsequent changes are covered.


## 2026-12-28 — CR-A59: per-operation HMAC argument-binding coverage

- Added explicit staging negative cases for register and rotate using a valid HMAC over original inputs, then altering the signed reason in the RPC call. Both must fail at HMAC verification before reviewer actor lookup. This closes the prior coverage imbalance where the full altered-argument matrix targeted revoke while register/rotate only had missing-proof direct-call tests.
- Added no-write assertions for reviewer keys, lifecycle events, and proof-use ledger. Test fixtures do not select or expose the private HMAC secret to service_role; outer transaction rolls back.
- CI passed all three workflows on SQL diagnostic commit 9593f83a4b7d61e84896147fcd745fc3baf318f4 and secret-exposure correction 7d10f4b1ccaceedbeddac7e9a29af5ab2294a205. Static guard commit 3e02033e7bc5166720c86740d0899f5186995a33 and its correction 5e48a9992e8c320ac03163c86286666809dd7304 require final CI confirmation.
- The SQL remains unexecuted. No staging database identified/authorized, no migration applied, no HMAC key provisioned, no bootstrap, merge, or deployment. High risk remains open/unvalidated.


## 2026-12-28 — CR-A60: corrected static guard and CI evidence

- The initial static-guard revision failed because its regex was over-escaped. It was corrected to a literal unsafe-projection check. This is a test-harness correction; it does not indicate an HMAC implementation failure.
- Backend Checks, Backend Smoke Test, and ABPAS Diagnostics all passed on code commit `5e48a9992e8c320ac03163c86286666809dd7304`. Backend Checks log explicitly reports `Reviewer RPC HMAC migration security invariants: PASS`, Node proof-frame tests, PostgreSQL parity-vector fixture tests, and reviewer-key store tests PASS.
- Register-only commits followed; source code remained unchanged after the tested code commit. This is CI/static evidence only. SQL/Node parity and all staging negative tests remain unexecuted against PostgreSQL. High risk remains open/unvalidated; no migration, key, bootstrap, merge, or deployment.


## 2026-12-28 — CR-A61: register/rotate test harness guard CI

- Added static guards for SQL canonical-frame helper usage, service_role execution, fixture SELECT grants, and balanced dollar-quoted blocks. An initial guard assertion was too strict about line formatting and caused CI failure; it was corrected to match the actual SQL source structure.
- All three CI workflows passed on corrected code commit `e17fad3204f62ab7f4e25b8c3c8b647de1ccd9bc`. Backend Checks logs confirm canonical proof-frame tests, PostgreSQL parity-vector fixtures, and HMAC migration security invariants PASS.
- These are repository tests only. Register/rotate SQL negative diagnostics remain unexecuted on staging PostgreSQL. No database state was changed; no secret provisioned, no bootstrap, merge, or deployment. High-risk live validation remains open.


## 2026-12-28 — CR-A62/CR-A63: HMAC preflight matrix hardening and staging test review

- CR-A62: Hardened the read-only HMAC preflight helper permission aggregate to require all six wrapper/helper combinations (three SECURITY DEFINER RPC wrappers × frame builder and proof verifier) to exist and have EXECUTE permission for the wrapper owner. Added a static regression guard. All three CI workflows passed on code commit `792f9c423907d55bef8dda7a4c301d12062572c4`.
- CR-A63: Audited the staging negative SQL source. The register/rotate test fixtures expose only proof MAC and arguments to service_role, not the HMAC secret; calls are executed under service_role; tampered reason must be rejected at MAC verification; final assertions compare reviewer keys/events/proof-use counts before explicit rollback. The revoke negative matrix uses one intentional replay fixture and expects exactly baseline+1 before outer rollback.
- Operations runbook numbering corrected and register/rotate altered-argument test requirement made explicit.
- Evidence remains limited to repository source and CI. PostgreSQL staging diagnostics remain unexecuted; target owners/grants, SQL/Node live parity, negative-case runtime behavior, and rollback behavior are unverified. No secret provisioned, no migration, no reviewer bootstrap, no merge/deploy.


## 2026-12-28 — CR-A64: SQL proof-frame Unicode canonicalization

- Gap: Node proof-frame builder enforces NFC; SQL frame encoder did not. SQL encoder now rejects non-NFC values before UTF-8 length-prefix encoding, preserving canonicalization parity for all framed fields.
- A first CI attempt correctly failed on a malformed function dollar-quote delimiter introduced during editing; delimiter corrected. Final code commit `1348a6a6067d1eb31e52d00acff5d643a72ce7f8` passed all three workflows. Backend Checks log explicitly confirms canonical frame tests, SQL parity-vector fixtures, and HMAC migration security invariants PASS.
- CI/static checks do not execute PostgreSQL PL/pgSQL. Live PostgreSQL version/function availability, decomposed-Unicode rejection, SQL/Node parity, and negative diagnostics remain unverified until authorized staging validation. No DB state change, secret provisioning, migration, bootstrap, merge, or deployment.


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

## 2026-12-28 — CR-A69: LGD identity guard and durable reviewer runtime integration

- Integrated the strict LGD identity consistency guard into the durable reviewer route path. A source record cannot pass trusted-evidence verification unless district LGD, tehsil LGD, village LGD, and normalized official name all match the candidate mapping; missing, blank, malformed, or mismatched values fail closed.
- Integrated protected `/api/narmada-x/review/status` and `/village-identity/resolve` routes with durable reviewer-key reads and awaited append-only Supabase audit writes. Audit storage failure returns 503 and no review result is issued. Audit migration 005 revokes all service-role table privileges then grants INSERT only; the overlapping older PR #48 migration was deliberately excluded.
- Retained HMAC proof controls and migration 006. Migration order 001–006 is present in the combined branch. No SQL was executed and no secret/key was provisioned.
- CI initially failed because a legacy synthetic durable-resolver test used an incomplete `{village,district,lgdCode}` payload. The test fixture was corrected to the required four-field LGD identity shape. All three workflows then passed on `2fa9377cfd3eb3eef3ef4b7b6856a259f3772596`: Backend Checks, Backend Smoke Test, ABPAS Diagnostics.
- Residual risks remain: no PostgreSQL staging runtime validation, no positive/negative HMAC RPC execution, no live RLS/grant/append-only validation, no real authorized government-record source retrieval, and no production deployment or disaster-recovery drill. PR #55 remains Draft/Open and unmerged. Production remains NO-GO until these blockers are proven.


## 2026-12-28 — Current authoritative status (PR #55, supersedes earlier design-only entries)

- **Current review branch:** `security/narmada-x-reviewer-rpc-hmac-proof-ci`; PR #55 is Draft/Open and unmerged. underlying code HEAD: `541a47607b36c3acd7e68268e5832c12ced0d955`; base PR #45 head: `414e7a1d5022367d257de100d8bf4452628ba2e9`.
- **HMAC RPC proof boundary: IMPLEMENTED IN THIS BRANCH; NOT LIVE-VALIDATED.** Migration `202612280006_narmada_x_reviewer_rpc_proof.sql` adds database-side HMAC proof verification for reviewer register/rotate/revoke RPCs, including key-state/time-window checks and transactional replay protection. The Node application signs the exact RPC proof frame using server-only configuration and fails closed when configuration is missing or invalid.
- **Ed25519 remains mandatory** for reviewer identity/authorization in the application. HMAC is an additional server-to-database control; it is not database-native Ed25519 verification and does not protect against compromise of the application runtime, HMAC secret, database owner, or privileged operators.
- **CI evidence:** Backend Checks, Backend Smoke Test, and ABPAS Diagnostics passed (3/3) on the reviewed branch HEAD. This is repository CI/static/application test evidence only.
- **Still HIGH / OPEN:** no target Supabase staging preflight output, live PostgreSQL migration execution, Node/SQL runtime parity output, HMAC negative-test execution, proof-key isolation/grant evidence, or rollback/no-state-change evidence has been collected. No HMAC key has been provisioned; migrations have not been applied. Do not enable reviewer administration or mark the database boundary validated.
- **Migration inventory in this PR branch:** `202612280001` through `202612280006`, in sequence. PR #48's duplicate audit-table migration `202612270001_narmada_x_audit_events.sql` is not part of the selected sequence and must not be applied alongside PR #52 migration `005`.
- **Next gate:** identify and explicitly authorize a disposable non-production Supabase project; run read-only preflight first; then, under separate explicit approval, apply and validate the ordered staging migrations, SQL/Node parity, privilege isolation, positive/negative HMAC cases, append-only audit, and rollback behavior. Production remains out of scope.
- **Actions not performed:** no staging or production SQL execution, migration, HMAC secret provisioning, reviewer bootstrap, PR merge, or deployment.


## 2026-12-29 — Owner-only reviewer capability boundary (follow-up branch)

- Policy confirmed by project owner: registrar authority (`canRegisterKeys=true`) is reserved to the owner/operator and cannot be delegated by an ordinary registrar.
- Follow-up branch: `fix/narmada-x-owner-only-registrar-grants`, based on PR #55 head `0f0dbd22785153132082bd3311bf6c1ee94ad898`. This is a separate, unmerged follow-up change; PR #55 remains Draft/Open/Unmerged.
- Node verifier rejects all API attempts to grant `canRegisterKeys=true`; it permits `canRevokeKeys=true` only when the active actor already has that capability. The Supabase store fails closed before making a registration RPC when registrar capability is requested.
- Migration 006 registration RPC independently enforces both boundaries after HMAC proof verification. A SECURITY INVOKER operator function grants/demotes capabilities only to the `postgres` SQL operator role, records `KEY_CAPABILITIES_CHANGED` in the same transaction, and is revoked from PUBLIC/anon/authenticated/service_role.
- The read-only HMAC preflight now checks that the operator function is executable by postgres and not by API roles. Static regression assertions were added for verifier, route, store, migration, and preflight behavior.
- **Validation status:** CI passed all three workflows on follow-up commit `fa0136dacc690683209346b9ae0d6f445cbb0457`: Backend Checks run 373, Backend Smoke Test run 647, and ABPAS Diagnostics run 364. The smoke suite executed the Node verifier, API route, Supabase store, and migration static assertions. The first CI attempt exposed a stale test assertion (the target capability was no longer tampered); that assertion was corrected and the rerun passed. Migration 006 remains unapplied; live grants, operator identity, SQL transaction behavior, and staging PostgreSQL negative tests remain unverified. No merge, deployment, secret provisioning, bootstrap, or database write has occurred.
