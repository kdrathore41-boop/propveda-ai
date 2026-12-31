# Narmada X — route storage cutover inventory

Branch: `security/narmada-x-durable-core-storage-ci`
Scope: static inventory of literal `read('<collection>')` and `write('<collection>', ...)` calls in `backend/server.js` (1,284 lines).

This is an engineering inventory only. It does not change runtime behavior, migrate data, or authorize production cutover.

## Collection access inventory

Counts are call-site occurrences found by static scan, not request volume or unique routes.

| Collection | Read calls | Write calls | Total call sites |
|---|---:|---:|---:|
| properties | 47 | 4 | 51 |
| evidence | 31 | 5 | 36 |
| buyers | 11 | 4 | 15 |
| actions | 10 | 2 | 12 |
| users | 8 | 4 | 12 |
| verification_cases | 8 | 3 | 11 |
| documents | 9 | 1 | 10 |
| consents | 5 | 5 | 10 |
| gis | 8 | 1 | 9 |
| audit | 7 | 1 | 8 |
| reports | 7 | 1 | 8 |
| snapshots | 5 | 1 | 6 |
| lead_submissions | 4 | 1 | 5 |
| site_visits | 4 | 1 | 5 |
| buyer_activity | 3 | 2 | 5 |
| consultations | 3 | 1 | 4 |
| crm_events | 2 | 1 | 3 |
| user_property_interest | 2 | 1 | 3 |
| timeline | 1 | 1 | 2 |
| provenance | 1 | 1 | 2 |
| **Total** | **178** | **39** | **217** |

## Critical multi-collection write groups

These must be converted to a single durable transaction, not independent writes:

1. Property creation / ABPAS ingestion: `properties`, `evidence`, `audit`.
2. Verification result: `verification_cases`, `evidence`, `audit`.
3. Buyer / lead intake and CRM flows: `buyers`, `users`, `consents`, `buyer_activity`, `crm_events`, `audit`, and sometimes `lead_submissions`.
4. Report generation: `reports`, `audit`, `crm_events`.
5. Property timeline / provenance / snapshot generation: reads across property, evidence, documents, GIS, audit, actions and reports; writes to `timeline`, `provenance`, or `snapshots` respectively.

These groupings are route-flow candidates from source inspection and require handler-by-handler confirmation before implementation.

## Cutover requirements

- Replace synchronous JSON reads/writes with awaited repository calls throughout every route and helper.
- No mixed mode where one route writes Supabase while another route writes JSON for the same collection.
- Preserve response shapes, status codes, authorization checks, evidence semantics, and audit behavior.
- Use the transaction runner for cross-collection invariants and optimistic version conflicts.
- Make legacy import resumable and idempotent; verify all 20 collections by canonical hashes and record-level reconciliation.
- Capture a verified backup and rehearse restore before switching the production read/write source.
- Add readiness output that clearly reports the selected storage backend and fails closed if durable storage is required but unavailable.
- Stage the switch behind an explicit server-side mode flag; default must remain legacy until an approved cutover.
- Do not merge, deploy, apply a production migration, alter production ACLs, or import live data without explicit approval.

## Known out-of-band storage paths

The server also reads a scheme research JSON file directly with `fs.existsSync` / `fs.readFileSync` (around lines 569–570 in the audited branch). This file is not one of the 20 collection-state rows and needs a separate storage/retention decision. Startup initializes data files and imports leads/site visits through a separate Supabase lead-store path; these are additional cutover seams.

## Verification status

This document records source inspection only. It is not a test result and does not imply that the server has been converted to asynchronous Supabase storage.
