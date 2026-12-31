-- Disposable PostgreSQL integration checks for the transactional site-visit RPC.
BEGIN;

CREATE TABLE public.lead_submissions (
  lead_id text PRIMARY KEY,
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.site_visits (
  visit_id text PRIMARY KEY,
  lead_id text NOT NULL REFERENCES public.lead_submissions(lead_id),
  project text,
  scheduled_at timestamptz,
  status text NOT NULL,
  previous_lead_status text,
  assigned_to text,
  notes text,
  feedback text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.lead_submissions(lead_id,payload)
VALUES ('lead-1', jsonb_build_object('status','QUALIFIED'));

\i supabase/migrations/202612300001_transactional_site_visit_lifecycle.sql

DO $$
DECLARE
  v_message text;
BEGIN
  BEGIN
    PERFORM public.manage_site_visit(NULL, 'lead-1', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'NULL action unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'Unsupported site visit action' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.manage_site_visit('NOT_A_REAL_ACTION', 'lead-1', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'unsupported action unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'Unsupported site visit action' THEN RAISE; END IF;
  END;
END;
$$;

SELECT public.manage_site_visit(
  'SCHEDULE',
  'lead-1',
  NULL,
  jsonb_build_object(
    'visitId','visit-1',
    'project','Disposable integration test',
    'scheduledAt',now()::text,
    'createdAt',now()::text,
    'updatedAt',now()::text
  ),
  NULL,
  'request-1'
);

CREATE FUNCTION public.reject_site_visit_update_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.event_type = 'SITE_VISIT_UPDATED' THEN
    RAISE EXCEPTION 'injected event-write failure' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reject_site_visit_update_event
BEFORE INSERT ON public.site_visit_events
FOR EACH ROW EXECUTE FUNCTION public.reject_site_visit_update_event();

DO $$
DECLARE
  v_failed boolean := false;
BEGIN
  BEGIN
    PERFORM public.manage_site_visit(
      'UPDATE','lead-1','visit-1',NULL,
      jsonb_build_object('status','COMPLETED'),NULL
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_failed := true;
  END;

  IF NOT v_failed THEN
    RAISE EXCEPTION 'injected event failure did not abort the RPC';
  END IF;
  IF (SELECT status FROM public.site_visits WHERE visit_id='visit-1') <> 'SCHEDULED' THEN
    RAISE EXCEPTION 'site visit mutation was not rolled back';
  END IF;
  IF (SELECT payload->>'status' FROM public.lead_submissions WHERE lead_id='lead-1') <> 'VISIT_SCHEDULED' THEN
    RAISE EXCEPTION 'lead status mutation was not rolled back';
  END IF;
  IF (SELECT count(*) FROM public.site_visit_events WHERE event_type='SITE_VISIT_UPDATED') <> 0 THEN
    RAISE EXCEPTION 'failed event write left a durable update event';
  END IF;
END;
$$;

ROLLBACK;
