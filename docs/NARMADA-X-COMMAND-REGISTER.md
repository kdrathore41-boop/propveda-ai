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

## Commands / state

- Latest reviewed branch head: `6d541f5e17d2e2b57c4ce47caf918cda71d7e789`.
- No PR merge, deployment, live database migration, or reviewer key bootstrap has been performed.
- Supabase migration order: `202612280001`, `202612280002`, `202612280003`, `202612280004`.
- Bootstrap is database-owner/operator-only; application roles including `service_role` are explicitly denied execution.
- Latest validation: earlier bootstrap implementation had 3/3 CI green; latest commit adds advisory-lock and SQL static test, so wait for its own CI before recording final status.
- Next: verify latest CI, then inspect service-role direct-RPC exposure and migration semantics. Live DB action requires separate explicit approval and a verified target project.
