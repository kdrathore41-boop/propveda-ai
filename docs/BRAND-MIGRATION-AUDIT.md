# Brand Migration Audit — PropVeda AI

Status: AUDIT ONLY. No production branding, service, database, API, domain, or customer-facing asset has been changed.

## Safety rules
- Keep `main` and the current Render deployment unchanged until a replacement brand is selected and cleared.
- Do not rename API routes, JSON/storage keys, database tables/columns, environment-variable names, WhatsApp template identifiers, or internal module identifiers as part of a visual rebrand unless a separate compatibility migration is designed.
- Preserve the existing backend, frontend, evidence graph, CRM, WhatsApp integration, Supabase data, and deployment history.
- Make branding changes on a separate branch, test them, and only merge after explicit approval and a verified rollback plan.

## Repository inspected
- Repository: `kdrathore41-boop/propveda-ai`
- Default branch: `main`
- Current app version in README: `1.4.1`
- Repository structure includes `backend/`, `frontend/`, `supabase/`, `data/`, `docs/`, and `.github/workflows/`.

## Confirmed visible/internal brand references
| Path | Current reference | Migration treatment |
|---|---|---|
| `README.md` | Product title and product description | Update after final name approval |
| `frontend/index.html` | Page title, sidebar brand, eyebrow labels, buyer/decision labels, footer | Update visible UI copy; preserve Amvexa corporate attribution |
| `frontend/manifest.json` | PWA name and short name | Update after final name approval |
| `frontend/sw.js` | Cache key `propveda-shell-v1` | Change only with cache-version strategy; do not break offline users |
| `frontend/buyer-intake.html` | Consent text and product attribution | Update legal/customer-facing copy after approval |
| `frontend/lead-inbox.html` | Page title and heading | Update visible UI copy |
| `backend/package.json` | Package name `propveda-ai-mvp` | Optional internal metadata; coordinate with deployment/build settings |
| `backend/server.js` | Health/readiness service labels, logs, consent/error text, source identifiers | Separate public display labels from stable internal identifiers; preserve API compatibility |
| `.env.example` | Comments, Render origin example, WhatsApp template example | Update examples only after domain/template migration is planned |
| `.github/workflows/*` | Workflow filenames include PropVeda naming | Optional housekeeping; preserve workflow triggers and IDs |

## Infrastructure and external dependencies — not yet verified
- GitHub repository slug: currently `propveda-ai`; rename only after the brand is approved and repository redirects/deployment integration are checked.
- Render service: current service has been known as `propveda-ai`; service rename and generated `onrender.com` hostname must be treated separately. Confirm service ID, custom domains, environment variables, deploy hooks, and GitHub auto-deploy connection before any change.
- Supabase: project ref, project URL, auth redirect URLs, storage policies, database objects, Edge Functions and secrets must be inventoried. Do not rename project or database objects merely for cosmetic branding.
- WhatsApp / Meta: approved template names and webhook configuration are operational identifiers; do not rename/delete templates until a replacement is approved and tested.
- DNS, custom domain, SSL, email, OAuth callbacks, CORS allowlist, external integrations, app icons and social handles need a separate dependency checklist.

## Required next steps
1. Select a candidate brand name.
2. Search exact and confusingly similar marks in relevant Indian trademark classes and assess counsel's clearance before public use.
3. Check domain, social handles, app-store and company-name availability.
4. Inventory every repository occurrence with a complete local/code search; GitHub code search index was not available during this audit, so the listed occurrences are confirmed examples, not an exhaustive count.
5. Inspect Render, Supabase, Meta/WhatsApp and DNS settings before proposing infrastructure changes.
6. Implement visible branding changes on this branch, run existing CI/smoke tests, review diff, then request approval before merge/deploy.

## Current decision
No replacement brand has been chosen. This branch contains this audit document only. Production remains unchanged.
