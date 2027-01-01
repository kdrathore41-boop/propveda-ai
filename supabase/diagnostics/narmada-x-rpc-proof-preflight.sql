-- READ-ONLY preflight for the proposed Narmada X reviewer RPC HMAC proof.
-- Run in the target Supabase SQL Editor as an authorized database operator.
-- This script does not create extensions, schemas, tables, secrets, or privileges.
-- Never paste secret values into tickets, logs, or chat.

-- 1) PostgreSQL version, pgcrypto installation/schema, and Data API exposed schemas.
select
  current_setting('server_version') as postgres_version,
  current_setting('pgrst.db_schemas', true) as postgrest_exposed_schemas,
  e.extname,
  e.extversion,
  n.nspname as extension_schema
from (select 1) seed
left join pg_extension e on e.extname = 'pgcrypto'
left join pg_namespace n on n.oid = e.extnamespace;

-- 2) Actual HMAC function signatures and whether service_role can execute them.
select
  n.nspname as function_schema,
  p.proname,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_function_result(p.oid) as result_type,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname = 'hmac'
order by n.nspname, identity_arguments;

-- 3) Schema privileges. Missing schemas return false rather than being created.
select
  schema_name,
  exists (select 1 from pg_namespace where nspname = schema_name) as schema_exists,
  case when exists (select 1 from pg_namespace where nspname = schema_name)
       then has_schema_privilege('service_role', schema_name, 'USAGE') else false end as service_role_has_usage,
  case when exists (select 1 from pg_namespace where nspname = schema_name)
       then has_schema_privilege('anon', schema_name, 'USAGE') else false end as anon_has_usage,
  case when exists (select 1 from pg_namespace where nspname = schema_name)
       then has_schema_privilege('authenticated', schema_name, 'USAGE') else false end as authenticated_has_usage
from (values ('private'), ('extensions'), ('vault')) as schemas(schema_name);

-- 4) Vault table grants only; does not read any Vault rows or secret values.
select
  relation_name,
  to_regclass(relation_name) is not null as relation_exists,
  case when to_regclass(relation_name) is null then false
       else has_table_privilege('service_role', to_regclass(relation_name), 'SELECT') end as service_role_can_select,
  case when to_regclass(relation_name) is null then false
       else has_table_privilege('service_role', to_regclass(relation_name), 'DELETE') end as service_role_can_delete
from (values ('vault.secrets'), ('vault.decrypted_secrets')) as relations(relation_name);

-- 5) Existing reviewer key admin RPC grants. These are expected to be callable
-- by service_role today; the future proof check must run inside these RPCs.
select
  p.oid::regprocedure::text as rpc_signature,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'revoke_narmada_x_reviewer_key',
    'register_narmada_x_reviewer_key',
    'rotate_narmada_x_reviewer_key',
    'bootstrap_narmada_x_first_reviewer'
  )
order by p.proname, rpc_signature;

-- 6) Private schema relations and effective service_role access, if the schema exists.
select
  c.oid::regclass::text as relation_name,
  c.relkind,
  has_table_privilege('service_role', c.oid, 'SELECT') as service_role_can_select,
  has_table_privilege('service_role', c.oid, 'INSERT') as service_role_can_insert,
  has_table_privilege('service_role', c.oid, 'UPDATE') as service_role_can_update,
  has_table_privilege('service_role', c.oid, 'DELETE') as service_role_can_delete
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'private'
order by relation_name;

-- Interpretation:
-- * No pgcrypto row means extension is not installed; do not assume HMAC is ready.
-- * service_role Vault SELECT/DELETE = do not store the proof key in Vault.
-- * service_role private-schema USAGE or key-table privileges require investigation.
-- * A helper function must not be directly executable by service_role if it can
--   return the key or act as an arbitrary MAC-generation oracle.
-- * Preserve this output securely; it contains metadata, not secret values.
