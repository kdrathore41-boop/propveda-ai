-- READ-ONLY deployment preflight. Run after migration 202612280006 is applied.
-- Never returns Vault secret contents.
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
)
select
 to_regclass('vault.decrypted_secrets') is not null as vault_available,
 to_regclass('private.narmada_x_rpc_proof_keys') is not null as proof_key_registry_available,
 to_regclass('private.narmada_x_rpc_proof_uses') is not null as replay_registry_available,
 (select n.nspname='extensions' from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto') as pgcrypto_in_extensions,
 (select schemas<>'' from exposed) as postgrest_schema_config_detected,
 (select schemas<>'' and not (','||replace(lower(schemas),' ','')||',') like '%,vault,%' from exposed) as vault_not_exposed_to_postgrest,
 (select schemas<>'' and not (','||replace(lower(schemas),' ','')||',') like '%,private,%' from exposed) as private_not_exposed_to_postgrest,
 not has_schema_privilege('service_role','private','USAGE') as service_role_cannot_use_private_schema,
 not has_function_privilege('service_role','private.narmada_x_verify_rpc_proof(text,text,timestamp with time zone,text,bytea,uuid)','EXECUTE') as service_role_cannot_call_proof_verifier,
 has_function_privilege('service_role','public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamp with time zone,text)','EXECUTE') as service_role_can_call_revocation_rpc,
 (to_regclass('vault.decrypted_secrets') is not null and not has_table_privilege('service_role',to_regclass('vault.decrypted_secrets'),'SELECT')) as service_role_cannot_read_decrypted_vault_secrets,
 (to_regclass('vault.secrets') is not null and not has_table_privilege('service_role',to_regclass('vault.secrets'),'SELECT')) as service_role_cannot_read_vault_secret_metadata,
 (to_regclass('vault.secrets') is not null and not has_table_privilege('service_role',to_regclass('vault.secrets'),'DELETE')) as service_role_cannot_delete_vault_secrets,
 (select count(*) from private.narmada_x_rpc_proof_keys where status='ACTIVE') as active_proof_key_count,
 (select count(*) from private.narmada_x_rpc_proof_uses) as consumed_proof_count;
