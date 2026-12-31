# Property command route integration contract

Status: design/test contract only. The live Express handlers in `backend/server.js`
still use synchronous JSON-file reads and writes. This document does not authorize
or perform a route cutover, database migration, merge, or deployment.

## Required route mapping

| Existing route | Transactional command | Collections in one commit | Success response to preserve |
| --- | --- | --- | --- |
| `POST /api/properties` | `createProperty({ property, auditRecord })` | `properties`, `audit` | HTTP 201 with the created property |
| `PATCH /api/properties/:id` | `updateProperty({ propertyId, changes, auditRecord })` | `properties`, `audit` | HTTP 200 with `{ property: publicPropertyView(updated), updatedAt }` |
| `PATCH /api/properties/:id/status` | `changeInventoryStatus({ propertyId, status, auditRecord })` | `properties`, `audit` | HTTP 200 with `{ propertyId, inventoryStatus }` |
| `POST /api/properties/:id/evidence` | `appendEvidence({ propertyId, evidenceRecord, auditRecord })` | `properties`, `evidence`, `audit` | HTTP 201 with the evidence record |

## Authorization and validation invariants

- Keep the existing API security guard mounted before these routes; do not add a public
  exception for any mutation route.
- Preserve current request validation, including property type/purpose enums, non-negative
  numeric values, coordinate bounds, duplicate detection, allowed patch fields, and
  the cryptographic reviewer-attestation gate for VERIFIED evidence.
- Normalize legacy input aliases at the HTTP boundary before invoking commands:
  `type -> propertyType`, `askingPrice -> price`, and `area -> size`.
- Keep the public property projection unchanged. Never return internal property records
  from the create/update route unless that is the current documented response.
- Build audit records server-side; never accept client-supplied audit IDs, actor identity,
  or action names as authoritative.

## Error mapping

Use `mapPropertyCommandError` from `property-command-http-contract.js` for service
exceptions. It preserves 404 and duplicate 409 responses, maps validation TypeErrors
to 400, and returns a generic 500 body without leaking internal database errors.
The unsupported-field response retains the existing `{ error, fields }` shape.

| Condition | HTTP | Response contract |
| --- | ---: | --- |
| Missing property | 404 | `{ error: "Property not found." }` |
| Duplicate identity | 409 | `{ error, existingPropertyId }` |
| Invalid command / unsupported fields | 400 | `{ error }` or `{ error, fields }` |
| Unexpected storage failure | 500 | `{ error: "Property command could not be completed", code: "PROPERTY_COMMAND_FAILED" }` |

## Cutover sequence (not yet performed)

1. Complete async repository migration for every collection dependency in each route;
   do not mix JSON and Supabase writes.
2. Instantiate the command services only when the durable store is configured and
   readiness is fail-closed if it is not.
3. Preserve route authorization, request validation, response projections and status codes.
4. Run full backend smoke, API security, route integration, migration and reconciliation tests.
5. Require an approved backup, verified restore, import reconciliation and explicit
   production cutover approval before migration or deployment.


## Security and validation parity audit (2026-12-31)

The route adapter is not ready to mount. Source comparison against the current
`backend/server.js` handlers found these blockers:

- The legacy evidence endpoint is `POST /api/properties/:id/evidence`; it accepts
  `dimension`, `observation`, and `source`, creates the evidence ID on the server,
  normalizes status/confidence, validates mortgage-closure stage and document date,
  and rejects unattested `VERIFIED` writes with HTTP 403.
- The first adapter draft accepted a client-supplied `evidenceRecord`. That would
  have allowed callers to control the record ID and bypass the legacy attestation
  gate. This was corrected: the adapter now requires a server-side `buildEvidence`
  callback and `isUnattestedVerifiedWrite` gate, checks the gate before building
  or persisting evidence, and has a regression test asserting no builder/write occurs
  for an unattested `VERIFIED` request.
- The production evidence builder callback must still implement the exact legacy
  validation/normalization rules listed above before any route can be mounted.
- Property create must preserve the legacy type/purpose enums, non-negative price
  and size checks, coordinate bounds, generated IDs, and response shape. These are
  currently expected from the injected `buildProperty` callback and have not yet
  been parity-tested against the real server implementation.
- Property update still needs a dedicated patch normalizer that preserves empty/null
  clearing semantics for price/size/purpose/coordinates, rejects unknown fields with
  the existing `{ error, fields }` body, trims text fields, validates enums/numbers/
  coordinates, and removes legacy aliases from stored records. The current command
  service merge semantics are not yet equivalent for every clearing operation.
- Inventory status accepts only ACTIVE/INACTIVE and returns the canonical
  `propertyId`; the adapter now returns that value from the committed record.
- Keep the existing API authorization middleware ahead of all mutation handlers.
  The adapter itself is not an authorization boundary and must never be mounted
  outside that guard.

No production route was mounted and no data was changed. Remaining parity work must
be completed before any route cutover.
