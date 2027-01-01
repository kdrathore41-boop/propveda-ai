// Source-level regression checks for transactional site visit lifecycle.
// Live locking/rollback behavior is exercised by the disposable PostgreSQL integration test.
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const migration = read('supabase/migrations/202612300001_transactional_site_visit_lifecycle.sql');
const store = read('backend/supabase-lead-store.js');
const server = read('backend/server.js');
const inbox = read('frontend/lead-inbox.html');
const checks = [
  ['database RPC locks the lead row before lifecycle mutation', /for update/i.test(migration) && migration.indexOf('for update') < migration.indexOf("if p_action = 'SCHEDULE'")],
  ['NULL and unsupported actions fail closed before database mutation', /if p_action is null or p_action not in \('SCHEDULE','UPDATE','SET_LEAD_STATUS'\)/i.test(migration)],
  ['schedule retry key has a unique database constraint', /unique index[^;]+request_key/is.test(migration)],
  ['visit and lead status writes are inside one PostgreSQL function', /insert into public\.site_visits/i.test(migration) && /update public\.lead_submissions/i.test(migration)],
  ['site visit events are durable and append-only for service role', /create table if not exists public\.site_visit_events/i.test(migration) && /revoke all on public\.site_visit_events from anon, authenticated/i.test(migration) && /grant select, insert on public\.site_visit_events to service_role/i.test(migration)],
  ['RPC is invoker-rights and executable only by service role', /security invoker/i.test(migration) && /revoke all on function public\.manage_site_visit[^;]+from public, anon, authenticated/i.test(migration) && /grant execute on function public\.manage_site_visit[^;]+to service_role/i.test(migration)],
  ['server uses RPC for scheduling, visit updates, and lead-status serialization', /manageSiteVisit\(\{action:'SCHEDULE'/i.test(server) && /manageSiteVisit\(\{action:'UPDATE'/i.test(server) && /manageSiteVisit\(\{action:'SET_LEAD_STATUS'/i.test(server)],
  ['RPC client sends exact named function arguments', /p_action: action/i.test(store) && /p_request_key: requestKey/i.test(store)],
  ['unique-key races are returned as HTTP conflict', /23505/.test(server) && /siteVisitRpcError/.test(server)],
  ['Supabase visit reads and writes preserve the idempotency key', /requestKey: row\.request_key/i.test(store) && /request_key: visit\.requestKey/i.test(store)],
  ['legacy import resumes missing records with paginated identity scans', /existingLeadIds/i.test(store) && /existingVisitIds/i.test(store) && /listAllRows\(/i.test(store) && /limit=.*offset=/i.test(store)],
  ['legacy import has a durable completion checkpoint', /legacy_import_state/i.test(store) && /completed_at/i.test(store) && /legacy_import_state/i.test(read('supabase/migrations/202612300002_legacy_import_checkpoint.sql'))],
  ['legacy import preserves request keys and rejects conflicting key ownership', /request_key: requestKey/i.test(store) && /already assigned to a different visit/i.test(store)],
  ['frontend retains same idempotency key for retry of unchanged form', /getVisitRetry\(leadId,fingerprint\)/i.test(inbox) && /sessionStorage\.setItem/i.test(inbox) && /Idempotency-Key/i.test(inbox)],
  ['frontend clears persisted retry key only after successful scheduling', /clearVisitRetry\(leadId\)/i.test(inbox) && inbox.indexOf('clearVisitRetry(leadId)') > inbox.indexOf('await call(')],
  ['SQL rechecks closed visit state under row lock', /for update;[\s\S]*?closed site visit cannot be reopened/i.test(migration)],
  ['lead status changes share the lead lock and reject active visits', /SET_LEAD_STATUS/i.test(migration) && /active site visits prevent independent lead status changes/i.test(migration)],
  ['closing last active visit restores lead status transactionally', /not v_has_active[\s\S]*?update public\.lead_submissions/i.test(migration)]
];
let passed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'PASS: ' : 'FAIL: ') + name); if (ok) passed++; }
console.log('Transactional site visit checks: ' + passed + '/' + checks.length);
if (passed !== checks.length) process.exit(1);
