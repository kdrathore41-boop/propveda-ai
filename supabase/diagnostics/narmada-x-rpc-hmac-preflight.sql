-- READ-ONLY deployment preflight for Narmada X reviewer RPC HMAC proof protection.
-- Run after migration 202612280006 is applied. This query never returns secret values.
with auth_config as (
  select cfg as authenticator_setting
  from pg_catalog.pg_roles r
  left join lateral pg_catalog.unnest(coalesce(
    (select s.setconfig from pg_catalog.pg_db_role_setting s where s.setrole=r.oid and s.setdatabase=0),
    array[]::text[]
  )) cfg on cfg like 'pgrst.db_schemas=%'
  where r.rolname='authenticator'
),
exposed as (
  select coalesce(
    (select pg_catalog.split_part(authenticator_setting,'=',2) from auth_config where authenticator_setting is not null limit 1),
    current_setting('pgrst.db_schemas',true),
    ''
  ) as schemas
)
select
  (to_regclass('vault.decrypted_secrets') is not null) as vault_available,
  (to_regclass('private.narmada_x_rpc_proof_keys') is not null) as proof_key_registry_available,
  (to_regclass('private.narmada_x_rpc_proof_uses') is not null) as replay_registry_available,
  (select n.nspname='extensions' from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto') as pgcrypto_in_extensions,
  (select not (','||replace(replace(lower(schemas),' ',''),',',',')||',') like '%,vault,%' from exposed) as vault_not_exposed_to_postgrest,
  (select not (','||replace(replace(lower(schemas),' ',''),',',',')||',') like '%,private,%' from exposed) as private_not_exposed_to_postgrest,
  not has_schema_privilege('service_role','private','USAGE') as service_role_cannot_use_private_schema,
  not has_function_privilege('service_role','private.narmada_x_verify_rpc_proof(text,text,timestamp with time zone,text,bytea,uuid)','EXECUTE') as service_role_cannot_call_proof_verifier,
  has_function_privilege('service_role','public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamp with time zone,text)','EXECUTE') as service_role_can_call_revocation_rpc,
  (select count(*) from private.narmada_x_rpc_proof_keys where status='ACTIVE') as active_proof_key_count,
  (select count(*) from private.narmada_x_rpc_proof_uses) as consumed_proof_count;
