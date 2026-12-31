'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations',
  '202612310001_whatsapp_webhook_processing_lifecycle.sql'), 'utf8');

for (const column of ['processing_status', 'processing_attempts', 'processing_lease_expires_at',
  'processed_at', 'processing_last_error']) {
  assert.match(sql, new RegExp('add column if not exists ' + column));
}
assert.match(sql, /default 'PROCESSED'/, 'legacy events must not be replayed automatically');
assert.match(sql, /alter column processing_status set default 'PENDING'/, 'new events must enter the retry queue');
assert.match(sql, /for update skip locked/i, 'claims must be concurrency safe');
assert.match(sql, /earlier\.sender_id = e\.sender_id/, 'claims must preserve per-sender ordering');
assert.match(sql, /earlier\.processing_status in \('PENDING','PROCESSING','RETRYABLE_FAILED'\)/, 'later messages must wait for earlier non-terminal messages');
assert.match(sql, /processing_lease_expires_at < pg_catalog\.now\(\)/,
  'expired processing leases must be reclaimable');
assert.match(sql, /processing_attempts >= 10[\s\S]*'DEAD_LETTER'/,
  'repeated failures must reach a dead-letter state');
assert.match(sql, /grant execute on function public\.claim_whatsapp_webhook_events[\s\S]*to service_role/i);
assert.match(sql, /grant execute on function public\.finish_whatsapp_webhook_event[\s\S]*to service_role/i);
assert.match(sql, /revoke all on function public\.claim_whatsapp_webhook_events[\s\S]*from public, anon, authenticated/i);
assert.match(sql, /revoke all on function public\.finish_whatsapp_webhook_event[\s\S]*from public, anon, authenticated/i);

console.log('WhatsApp webhook processing migration tests passed.');
