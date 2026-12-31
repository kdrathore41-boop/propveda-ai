-- Integration checks for 202612310001_whatsapp_webhook_processing_lifecycle.sql.
-- Run only against disposable PostgreSQL with Supabase-compatible roles.
BEGIN;
CREATE TABLE public.whatsapp_webhook_events (
  dedupe_key text primary key,
  sender_id text,
  received_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb
);
INSERT INTO public.whatsapp_webhook_events (dedupe_key, sender_id, received_at)
VALUES ('legacy-1', '919000000000', now() - interval '1 day');
\i supabase/migrations/202612310001_whatsapp_webhook_processing_lifecycle.sql
DO $$
DECLARE
  v_first text;
  v_second text;
  v_other text;
  v_count integer;
BEGIN
  IF (SELECT processing_status FROM public.whatsapp_webhook_events WHERE dedupe_key='legacy-1') <> 'PROCESSED' THEN
    RAISE EXCEPTION 'historical rows must remain processed';
  END IF;
  INSERT INTO public.whatsapp_webhook_events (dedupe_key, sender_id, received_at)
  VALUES
    ('sender-a-1', '919111111111', now()),
    ('sender-a-2', '919111111111', now() + interval '1 second'),
    ('sender-b-1', '919222222222', now());
  IF (SELECT count(*) FROM public.whatsapp_webhook_events WHERE processing_status='PENDING') <> 3 THEN
    RAISE EXCEPTION 'new events must default to pending';
  END IF;
  SELECT dedupe_key INTO v_first
  FROM public.claim_whatsapp_webhook_events(10, 90)
  WHERE sender_id='919111111111';
  IF v_first <> 'sender-a-1' THEN RAISE EXCEPTION 'first sender event was not claimed first'; END IF;
  SELECT count(*) INTO v_count
  FROM public.claim_whatsapp_webhook_events(10, 90)
  WHERE sender_id='919111111111';
  IF v_count <> 0 THEN RAISE EXCEPTION 'later event for same sender was claimed concurrently'; END IF;
  IF NOT public.finish_whatsapp_webhook_event('sender-a-1', true, null) THEN
    RAISE EXCEPTION 'first event could not be acknowledged';
  END IF;
  SELECT dedupe_key INTO v_second
  FROM public.claim_whatsapp_webhook_events(10, 90)
  WHERE sender_id='919111111111';
  IF v_second <> 'sender-a-2' THEN RAISE EXCEPTION 'next sender event did not advance after acknowledgement'; END IF;
  IF NOT public.finish_whatsapp_webhook_event('sender-a-2', false, 'temporary') THEN
    RAISE EXCEPTION 'retryable failure could not be recorded';
  END IF;
  IF (SELECT processing_status FROM public.whatsapp_webhook_events WHERE dedupe_key='sender-a-2') <> 'RETRYABLE_FAILED' THEN
    RAISE EXCEPTION 'failed event must become retryable';
  END IF;
  IF NOT has_function_privilege('anon','public.claim_whatsapp_webhook_events(integer,integer)','EXECUTE') = false THEN
    RAISE EXCEPTION 'anon must not execute claim RPC';
  END IF;
END;
$$;
ROLLBACK;
