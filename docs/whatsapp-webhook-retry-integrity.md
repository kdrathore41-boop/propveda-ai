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
