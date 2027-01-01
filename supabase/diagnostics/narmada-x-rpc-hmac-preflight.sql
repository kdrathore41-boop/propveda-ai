-- READ-ONLY deployment preflight. Run after migration 202612280006 is applied.
-- Checks private key-registry isolation; does not read or return key material.
with auth_config as (
 select u.cfg as setting from pg_catalog.pg_roles r
 left join lateral pg_catalog.unnest(coalesce(
  (select s.setconfig from pg_catalog.pg_db_role_setting s
   where s.setrole=r.oid and s.setdatabase in (0,(select oid from pg_catalog.pg_database where datname=pg_catalog.current_database()))
   order by (s.setdatabase=(select oid from pg_catalog.pg_database where datname=pg_catalog.current_database())) desc
   limit 1),
  array[]::text[])) as u(cfg) on u.cfg like 'pgrst.db_schemas=%'
 where r.rolname='authenticator'
), exposed as (
 select coalesce(
  (select pg_catalog.split_part(setting,'=',2) from auth_config where setting is not null limit 1),
  pg_catalog.current_setting('pgrst.db_schemas',true),'') as schemas
), public_rpc_counts as (
 select p.proname,count(*) as overload_count
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in (
  'register_narmada_x_reviewer_key','rotate_narmada_x_reviewer_key','revoke_narmada_x_reviewer_key')
 group by p.proname
)
select
 to_regclass('private.narmada_x_rpc_proof_keys') is not null as proof_key_registry_available,
 to_regclass('private.narmada_x_rpc_proof_uses') is not null as replay_registry_available,
 (select n.nspname='extensions' from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto') as pgcrypto_in_extensions,
 (select schemas<>'' from exposed) as postgrest_schema_config_detected,
 (select schemas<>'' and not (','||replace(lower(schemas),' ','')||',') like '%,vault,%' from exposed) as vault_not_exposed_to_postgrest,
 (select schemas<>'' and not (','||replace(lower(schemas),' ','')||',') like '%,private,%' from exposed) as private_not_exposed_to_postgrest,
 not has_schema_privilege('service_role','private','USAGE') as service_role_cannot_use_private_schema,
 not has_function_privilege('service_role','private.narmada_x_verify_rpc_proof(text,text,timestamp with time zone,text,bytea,uuid)','EXECUTE') as service_role_cannot_call_proof_verifier,
 has_function_privilege('service_role','public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamp with time zone,text)','EXECUTE') as service_role_can_call_revocation_rpc,
 has_function_privilege('service_role','public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid,text,timestamp with time zone,text)','EXECUTE') as service_role_can_call_registration_rpc,
 has_function_privilege('service_role','public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid,uuid,text,timestamp with time zone,text)','EXECUTE') as service_role_can_call_rotation_rpc,
 (select count(*)=3 and count(distinct p.proowner)=1
    and bool_and(p.prosecdef)
    and bool_and(coalesce(p.proconfig,'{}'::text[]) @> array['search_path=""'])
    and bool_and(pg_catalog.pg_get_userbyid(p.proowner) not in ('service_role','anon','authenticated'))
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('register_narmada_x_reviewer_key','rotate_narmada_x_reviewer_key','revoke_narmada_x_reviewer_key')) as reviewer_wrappers_secure_definer_with_pinned_search_path,
 (select bool_and(p.proowner=(select c.relowner from pg_catalog.pg_class c where c.oid=to_regclass('private.narmada_x_rpc_proof_keys')))
    and bool_and(p.proowner=(select c.relowner from pg_catalog.pg_class c where c.oid=to_regclass('private.narmada_x_rpc_proof_uses')))
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('register_narmada_x_reviewer_key','rotate_narmada_x_reviewer_key','revoke_narmada_x_reviewer_key')) as wrapper_owner_matches_private_registry_owner,
 (select p.prosecdef is false and coalesce(p.proconfig,'{}'::text[]) @> array['search_path=""']
    and pg_catalog.pg_get_userbyid(p.proowner) not in ('service_role','anon','authenticated')
  from pg_catalog.pg_proc p where p.oid=to_regprocedure('private.narmada_x_verify_rpc_proof(text,text,timestamp with time zone,text,bytea,uuid)')) as proof_verifier_invoker_with_pinned_search_path,
 (select count(*)=6 and bool_and(has_function_privilege(pg_catalog.pg_get_userbyid(w.proowner), h.helper_oid, 'EXECUTE'))
  from pg_catalog.pg_proc w cross join lateral (values
    (to_regprocedure('private.narmada_x_build_rpc_proof_frame(text,text,timestamp with time zone,text[])')),
    (to_regprocedure('private.narmada_x_verify_rpc_proof(text,text,timestamp with time zone,text,bytea,uuid)'))
  ) as h(helper_oid)
  where w.oid in (
    to_regprocedure('public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid,text,timestamp with time zone,text)'),
    to_regprocedure('public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid,uuid,text,timestamp with time zone,text)'),
    to_regprocedure('public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamp with time zone,text)')
  ) and h.helper_oid is not null) as private_helpers_executable_by_reviewer_wrapper_owner,
 coalesce((select overload_count=1 from public_rpc_counts where proname='register_narmada_x_reviewer_key'),false) as exactly_one_register_rpc_overload,
 coalesce((select overload_count=1 from public_rpc_counts where proname='rotate_narmada_x_reviewer_key'),false) as exactly_one_rotate_rpc_overload,
 coalesce((select overload_count=1 from public_rpc_counts where proname='revoke_narmada_x_reviewer_key'),false) as exactly_one_revoke_rpc_overload,
 (to_regprocedure('public.bootstrap_narmada_x_first_reviewer(text,text,text,timestamp with time zone,timestamp with time zone,text,uuid)') is not null
  and not has_function_privilege('service_role',to_regprocedure('public.bootstrap_narmada_x_first_reviewer(text,text,text,timestamp with time zone,timestamp with time zone,text,uuid)'),'EXECUTE')) as service_role_cannot_bootstrap_first_reviewer,
 (to_regprocedure('public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)') is not null
  and has_function_privilege('postgres',to_regprocedure('public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)'),'EXECUTE')
  and not has_function_privilege('service_role',to_regprocedure('public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)'),'EXECUTE')
  and not has_function_privilege('anon',to_regprocedure('public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)'),'EXECUTE')
  and not has_function_privilege('authenticated',to_regprocedure('public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)'),'EXECUTE')) as owner_only_operator_capability_rpc,
 (to_regclass('public.narmada_x_reviewer_keys') is not null and not has_table_privilege('service_role',to_regclass('public.narmada_x_reviewer_keys'),'INSERT')
  and not has_table_privilege('service_role',to_regclass('public.narmada_x_reviewer_keys'),'UPDATE')
  and not has_table_privilege('service_role',to_regclass('public.narmada_x_reviewer_keys'),'DELETE')) as service_role_cannot_directly_mutate_reviewer_keys,
 (to_regclass('public.narmada_x_reviewer_key_events') is not null and not has_table_privilege('service_role',to_regclass('public.narmada_x_reviewer_key_events'),'INSERT')
  and not has_table_privilege('service_role',to_regclass('public.narmada_x_reviewer_key_events'),'UPDATE')
  and not has_table_privilege('service_role',to_regclass('public.narmada_x_reviewer_key_events'),'DELETE')) as service_role_cannot_directly_mutate_reviewer_events,
 not has_table_privilege('service_role','private.narmada_x_rpc_proof_keys','SELECT') as service_role_cannot_read_proof_key_registry,
 (not has_table_privilege('service_role','private.narmada_x_rpc_proof_keys','INSERT') and not has_table_privilege('service_role','private.narmada_x_rpc_proof_keys','UPDATE') and not has_table_privilege('service_role','private.narmada_x_rpc_proof_keys','DELETE')) as service_role_cannot_mutate_proof_key_registry,
 (select count(*) from private.narmada_x_rpc_proof_keys where status='ACTIVE') as active_proof_key_count,
 (select count(*) from private.narmada_x_rpc_proof_uses) as consumed_proof_count;
