# WhatsApp webhook retry and intake integrity

## Current verified code path

1. `createWhatsAppWebhookRouter` verifies the Meta HMAC signature.
2. `SupabaseLeadStore.saveWhatsAppEvents` inserts raw events with a unique `dedupe_key`.
3. The webhook processes only events returned as newly inserted.
4. Intake state is then read and written separately.
5. A completed intake calls `onLeadReady`, which currently writes user, buyer, consent, lead, CRM event, and audit through separate JSON/Supabase operations.
6. The webhook sets `leadPersisted` only after the callback returns.

## Failure window

If the raw event insert succeeds but intake processing fails afterward, Meta may retry the same message. The unique event insert then returns no newly inserted event, so the retry does not re-run the intake state transition. The event is durable but can remain unprocessed.

A second failure window exists between creating a completed intake's CRM records and saving `leadPersisted=true`. The lead callback currently has a lead lookup guard, but user/buyer/consent/CRM/audit writes are not one atomic unit.

## Required design before route cutover

- Keep raw webhook events immutable and deduplicated.
- Add explicit processing lifecycle fields or a dedicated event-processing table: PENDING, PROCESSING, PROCESSED, RETRYABLE_FAILED, DEAD_LETTER.
- Claim work atomically with a lease/attempt counter so concurrent webhook deliveries cannot process the same event twice.
- Reclaim expired PROCESSING leases; retries must process already-stored PENDING/RETRYABLE_FAILED events, not only newly inserted events.
- Make intake state advancement and event completion acknowledgement durable and idempotent.
- Persist completed intake records and their user/buyer/consent/lead/CRM/audit records in one transaction using the WhatsApp buyer-intake command service.
- Use a stable idempotency key derived from the WhatsApp message ID and sender for each state transition; do not use timestamps as the only duplicate guard.
- Do not send customer replies inside the database transaction. Use a transactional outbox for replies/notifications, with delivery status and retry policy.
- Add tests for: failure after raw event insert, retry of an existing pending event, expired lease recovery, concurrent duplicate delivery, failure during lead commit, retry after lead commit but before acknowledgement, and opt-out ordering.
- Keep the existing production route unchanged until the new event lifecycle, migration, service adapter, and route tests are complete and approved.

## Current status

- Atomic WhatsApp completed-intake command service and unit tests exist on the draft PR branch.
- The service is not wired into the webhook route.
- CI for the latest commit has not yet reported a run/status in the available GitHub results.
- No production database migration, route cutover, merge, or deployment was performed.

## Draft implementation update — 2026-12-31

The current draft branch now includes:
- Supabase RPC adapter methods for claiming and finishing webhook events.
- A lease-based worker that processes claimed rows and marks failures retryable (or dead-letter after ten attempts in SQL).
- Webhook POST integration that persists incoming events, then claims from the durable queue. Previously stored events can therefore be retried even when Meta's duplicate insert returns no new row.
- The lifecycle migration preserves historical rows as PROCESSED and changes the default for newly inserted rows to PENDING.

Important deployment order and remaining blockers:
1. Apply and verify the lifecycle migration before deploying this webhook code. The migration has not been applied to the live Supabase project.
2. The current onLeadReady callback still uses legacy multi-file JSON writes for users, buyers, consents, CRM events and audit, while the lead itself may use Supabase. This mixed persistence is not an acceptable production transaction boundary.
3. The onOptOut callback also uses legacy JSON storage. It must be moved to the consent transaction service and durable repositories before production use.
4. Per-sender ordering is now enforced in the draft claim RPC: a later event is not claimable while an earlier event from that sender is pending, processing, or retryable. A partial index supports the ordering lookup. PostgreSQL integration coverage has been added but has not yet run.
5. WhatsApp outbound replies are not yet in a durable outbox. A crash after intake state persistence but before reply delivery can lose a reply; retrying blindly could duplicate a reply.
6. PostgreSQL integration tests, live migration, full webhook E2E, and CI confirmation remain outstanding.

No production migration, merge, or deployment was performed. Keep this PR draft until the above persistence, ordering, and delivery blockers are resolved.


The migration workflow now includes a disposable PostgreSQL test for historical-row preservation, PENDING defaults, per-sender sequencing, retryable failure, and RPC execute privileges. CI has not yet reported a run for the latest head.
