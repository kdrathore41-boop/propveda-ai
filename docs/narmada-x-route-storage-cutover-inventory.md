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
| **Total** | **176** | **41** | **217** |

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

## API contract parity audit — property mutation adapter

Source comparison of the existing Express handlers with the draft command adapter found:

- Property Create's legacy handler returns HTTP 201 with the created property record. The adapter also returns 201 with the result of `buildProperty`; production parity still depends on injecting the same builder and ID/default generation behavior.
- Property Update returns `{ property: publicPropertyView(updated), updatedAt }` with HTTP 200. The adapter preserves this response envelope and uses the existing public projection dependency.
- Inventory status returns `{ propertyId, inventoryStatus }`; the command service normalizes ACTIVE/INACTIVE and rejects other values.
- Duplicate Create/Update conflicts retain HTTP 409 and `existingPropertyId`; missing properties map to 404. Unexpected command failures intentionally return a generic 500 without leaking internal error details.
- The current server exposes **two distinct endpoints**: `POST /api/properties/:id/evidence` and `POST /api/properties/:id/evidence/ingest`. The generic `/evidence` endpoint requires `dimension`, `observation`, and `source`; validates closure stage/date; defaults unknown status/confidence to `NOT_CHECKED`/`UNKNOWN`; creates a server-side evidence ID; and returns the evidence row with HTTP 201. The current `buildLegacyEvidenceRecord` helper mirrors this generic endpoint's field shape, and the adapter's `appendEvidence` service can persist it with an `EVIDENCE_ADDED` audit record in one transaction, subject to route-level parity tests.
- The separate `/evidence/ingest` endpoint requires `sourceKey`, resolves source metadata server-side, and records `sourceKey`, `verificationMethod`, and `rawEvidenceRef`. The generic `appendEvidence` adapter is **not** a drop-in replacement for this source-ingest endpoint; it needs a dedicated sourceKey-aware builder/handler and tests before transactional wiring.

- The mutation adapter is not mounted in `backend/server.js`. These tests exercise isolated handlers only; they do not prove production routes use the transaction services.

This audit is static source comparison. It does not claim runtime end-to-end parity or authorize route mounting.

## Second-pass route transaction dependency audit (2026-12-31)

A source read of the current Express handlers confirms additional write groups beyond
the first four command routes. These remain synchronous JSON operations and are not
covered by the isolated transactional adapters.

| Existing flow | Current sequential write set | Required atomic command boundary |
| --- | --- | --- |
| Property snapshot creation | `snapshots` then `audit` | `snapshots + audit` |
| Buyer profile create/update | `buyers` then `audit` | `buyers + audit` |
| Buyer activity | `buyer_activity` then `audit` | `buyer_activity + audit` |
| CRM contact create | `users`, then `crm_events`, then `audit` | `users + crm_events + audit` |
| CRM contact update | `users` then `crm_events` | `users + crm_events` |
| CRM property interest | `user_property_interest` then `crm_events` | `user_property_interest + crm_events` |
| Consent grant/withdraw | `consents`, then `crm_events`, then `audit` | `consents + crm_events + audit` |
| Document record creation | `documents` then `audit` | `documents + audit` |
| GIS evidence creation | `gis` then `audit` | `gis + audit` |
| Saved report generation | `reports`, then `audit`, then `crm_events` | `reports + audit + crm_events` |
| Consultation request | `consultations`, then `crm_events`, then `audit` | `consultations + crm_events + audit` |

The table describes source-code order, not a successful transaction. A process failure
between writes can leave a record without its matching audit/CRM event or vice versa.
Some flows intentionally omit one of the side collections (for example, CRM contact
update does not currently append an audit row); the cutover must preserve that behavior
unless a separately reviewed product decision changes it.

### Cutover consequence

Do not mount the property-only adapters and then leave these flows on JSON. The
transactional conversion must include every write group above, plus read dependencies
and existing retention caps, before switching a collection to Supabase. Add route-level
failure-injection tests proving that a failed commit leaves every collection unchanged.
