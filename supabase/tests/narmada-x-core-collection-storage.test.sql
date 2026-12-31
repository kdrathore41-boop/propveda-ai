-- Integration checks for 202612300009_narmada_x_core_collection_storage.sql.
-- Run only against an ephemeral PostgreSQL database with Supabase-compatible roles.
SET ROLE service_role;
DO $$
DECLARE
  v_result jsonb;
  v_failed boolean;
BEGIN
  IF has_table_privilege('anon','public.narmada_x_collection_state','SELECT')
     OR has_table_privilege('authenticated','public.narmada_x_collection_state','SELECT') THEN
    RAISE EXCEPTION 'public roles unexpectedly have collection table read access';
  END IF;
  IF NOT has_table_privilege('service_role','public.narmada_x_collection_state','UPDATE')
     OR NOT has_function_privilege('service_role','public.narmada_x_commit_collections(jsonb,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role is missing required storage permissions';
  END IF;

  v_result := public.narmada_x_commit_collections(
    '[{"collection":"properties","records":[{"id":"ci-property-1"}]}]'::jsonb,
    '{"properties":0}'::jsonb
  );
  IF v_result->>'properties' <> '1' THEN
    RAISE EXCEPTION 'valid commit did not return version 1: %', v_result;
  END IF;
  IF (SELECT records->0->>'id' FROM public.narmada_x_collection_state WHERE collection_name='properties') <> 'ci-property-1' THEN
    RAISE EXCEPTION 'valid commit did not persist records';
  END IF;

  v_failed := false;
  BEGIN
    PERFORM public.narmada_x_commit_collections(
      '[{"collection":"properties","records":[]}]'::jsonb,
      '{"properties":0}'::jsonb
    );
  EXCEPTION WHEN SQLSTATE '40001' THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'stale version was not rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.narmada_x_commit_collections(
      '[{"collection":"properties","records":[]}]'::jsonb,
      '{"properties":"abc"}'::jsonb
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'non-numeric version was not rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.narmada_x_commit_collections(
      '[{"collection":"evidence","records":[]},{"collection":"evidence","records":[]}]'::jsonb,
      '{"evidence":0}'::jsonb
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'duplicate collection update was not rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.narmada_x_commit_collections(
      '[{"collection":"evidence","records":[{"id":"must-rollback"}]},{"collection":"properties","records":[]}]'::jsonb,
      '{"evidence":0,"properties":0}'::jsonb
    );
  EXCEPTION WHEN SQLSTATE '40001' THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'multi-collection version conflict was not rejected'; END IF;
  IF (SELECT version FROM public.narmada_x_collection_state WHERE collection_name='evidence') <> 0 THEN
    RAISE EXCEPTION 'partial write occurred after multi-collection conflict';
  END IF;
END;
$$;
RESET ROLE;
