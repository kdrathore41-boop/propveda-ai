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

## Commands / state

- Reviewed branch: `feature/village-identity-registry`; latest new commit in this step: `25b82f07bda24370eca88fedd9b76347d2daa443` (design record).
- Security Register updated to keep direct `service_role` RPC spoofing risk High and mark HMAC proof as proposed, not implemented.
- No code/runtime behavior changed in this step. No PR merge, deployment, live database migration, HMAC secret provisioning, or reviewer key bootstrap has been performed.
- Supabase migration order remains: `202612280001`, `202612280002`, `202612280003`, `202612280004`.
- Next engineering task: validate target-project `pgcrypto` and private-schema permissions, then implement canonical HMAC proof across register/rotate/revoke RPCs with parity, constant-time comparison, replay, key-rotation, and fail-closed tests. Do not claim independent database Ed25519 verification.
- Live DB action requires separate explicit approval and a verified target project.
