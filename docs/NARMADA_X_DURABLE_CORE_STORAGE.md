# Narmada X durable core storage — staged rollout

## Stage 1: storage foundation

This change adds a server-only Supabase collection store and a PostgreSQL transaction boundary for the 20 JSON collections currently used by the backend. The payload shape remains an array of existing application records, allowing a staged API cutover without changing customer-facing record formats.

The commit RPC accepts a bounded allowlist of collection names, requires an expected version for every collection, locks rows in a stable order, rejects stale writers, updates multiple collections in one PostgreSQL transaction, and returns the new version for every committed collection.

RLS is enabled and no anon or authenticated policies are created. The service-role key must remain server-side.

## Explicitly not completed by Stage 1

- backend/server.js still uses synchronous JSON read/write calls.
- No production data has been copied or changed.
- No live Supabase migration has been applied.
- No Render disk/configuration, backup, or restore setting has been changed.
- The application does not use this store yet.

## Required next stages

1. Add route-safe asynchronous read/write/transaction helpers and convert API handlers without changing response semantics.
2. Add resumable, per-collection legacy import with stable IDs, row counts, checksums, and restart-safe reconciliation tests. Keep JSON as source until reconciliation is verified.
3. Add backup/restore verification and readiness checks before production cutover.

Do not declare production readiness until application cutover, live migration, reconciliation, backup, and restore have each been independently verified.
## Storage-model trade-off

This is a compatibility bridge, not the final normalized relational model: each existing collection is stored as one JSONB array row. That preserves the current record shape and enables transactional multi-collection commits with optimistic concurrency, but it also means whole-collection read/write amplification and collection-level write contention. Before high-volume use, hot collections should move to per-record relational tables with appropriate indexes and foreign keys. The API cutover must measure collection sizes and request latency; do not treat this bridge as proof of unlimited scale.
