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

DO $$
BEGIN
  IF to_regclass('public.whatsapp_webhook_events') IS NULL THEN
    RAISE EXCEPTION 'webhook events fixture was not created';
  END IF;
END;
$$;

DO $$
DECLARE
  v_first text;
  v_second text;
  v_first_token uuid;
  v_second_token uuid;
  v_old_token uuid;
  v_new_token uuid;
  v_dead_token uuid;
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
  WHERE sender_id='919111111111' AND dedupe_key='sender-a-1';
  SELECT processing_claim_token INTO v_first_token
  FROM public.whatsapp_webhook_events WHERE dedupe_key='sender-a-1';
  IF v_first <> 'sender-a-1' OR v_first_token IS NULL THEN
    RAISE EXCEPTION 'first sender event was not claimed with a token';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.claim_whatsapp_webhook_events(10, 90)
  WHERE sender_id='919111111111';
  IF v_count <> 0 THEN RAISE EXCEPTION 'later event for same sender was claimed concurrently'; END IF;

  IF NOT public.finish_whatsapp_webhook_event('sender-a-1', v_first_token, true, null) THEN
    RAISE EXCEPTION 'first event could not be acknowledged with its claim token';
  END IF;
  SELECT dedupe_key INTO v_second
  FROM public.claim_whatsapp_webhook_events(10, 90)
  WHERE sender_id='919111111111' AND dedupe_key='sender-a-2';
  SELECT processing_claim_token INTO v_second_token
  FROM public.whatsapp_webhook_events WHERE dedupe_key='sender-a-2';
  IF v_second <> 'sender-a-2' OR v_second_token IS NULL THEN
    RAISE EXCEPTION 'next sender event did not advance after acknowledgement';
  END IF;
  IF NOT public.finish_whatsapp_webhook_event('sender-a-2', v_second_token, false, 'temporary') THEN
    RAISE EXCEPTION 'retryable failure could not be recorded with its claim token';
  END IF;
  IF (SELECT processing_status FROM public.whatsapp_webhook_events WHERE dedupe_key='sender-a-2') <> 'RETRYABLE_FAILED' THEN
    RAISE EXCEPTION 'failed event must become retryable';
  END IF;

  INSERT INTO public.whatsapp_webhook_events (dedupe_key, sender_id, received_at)
  VALUES ('lease-expiry', '919333333333', now() + interval '2 seconds');
  PERFORM 1 FROM public.claim_whatsapp_webhook_events(10, 90) WHERE dedupe_key='lease-expiry';
  SELECT processing_claim_token INTO v_old_token
  FROM public.whatsapp_webhook_events WHERE dedupe_key='lease-expiry';
  UPDATE public.whatsapp_webhook_events
     SET processing_lease_expires_at = now() - interval '1 second'
   WHERE dedupe_key='lease-expiry';
  PERFORM 1 FROM public.claim_whatsapp_webhook_events(10, 90) WHERE dedupe_key='lease-expiry';
  SELECT processing_claim_token INTO v_new_token
  FROM public.whatsapp_webhook_events WHERE dedupe_key='lease-expiry';
  IF v_old_token IS NULL OR v_new_token IS NULL OR v_old_token = v_new_token THEN
    RAISE EXCEPTION 'expired lease was not reclaimed with a fresh claim token';
  END IF;
  IF public.finish_whatsapp_webhook_event('lease-expiry', v_old_token, true, null) THEN
    RAISE EXCEPTION 'stale worker token must not acknowledge a reclaimed event';
  END IF;
  IF NOT public.finish_whatsapp_webhook_event('lease-expiry', v_new_token, true, null) THEN
    RAISE EXCEPTION 'current worker token must acknowledge reclaimed event';
  END IF;

  INSERT INTO public.whatsapp_webhook_events (dedupe_key, sender_id, received_at, processing_attempts)
  VALUES ('dead-letter', '919444444444', now() + interval '3 seconds', 9);
  PERFORM 1 FROM public.claim_whatsapp_webhook_events(10, 90) WHERE dedupe_key='dead-letter';
  SELECT processing_claim_token INTO v_dead_token
  FROM public.whatsapp_webhook_events WHERE dedupe_key='dead-letter';
  IF (SELECT processing_attempts FROM public.whatsapp_webhook_events WHERE dedupe_key='dead-letter') <> 10 THEN
    RAISE EXCEPTION 'claim attempt count did not reach the dead-letter threshold';
  END IF;
  IF NOT public.finish_whatsapp_webhook_event('dead-letter', v_dead_token, false, 'permanent failure') THEN
    RAISE EXCEPTION 'tenth failed attempt could not be finalized';
  END IF;
  IF (SELECT processing_status FROM public.whatsapp_webhook_events WHERE dedupe_key='dead-letter') <> 'DEAD_LETTER' THEN
    RAISE EXCEPTION 'tenth failed attempt must enter dead letter';
  END IF;

  IF has_function_privilege('anon','public.claim_whatsapp_webhook_events(integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute claim RPC';
  END IF;
END;
$$;
ROLLBACK;
