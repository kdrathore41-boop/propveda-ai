-- STAGING-ONLY negative smoke test for direct service_role RPC calls without HMAC proof.
-- Requires migration 202612280006 and the three RPC signatures to be installed.
-- Calls use otherwise-valid millisecond-precision arguments so the RPC reaches
-- the mandatory proof-frame builder and rejects the absent proof, not input validation.
-- Run as a privileged SQL operator; the test switches to service_role for the RPC calls.

begin;
set local role service_role;

do $$
declare
  v_message text;
  v_valid_from timestamptz := date_trunc('milliseconds',clock_timestamp()-interval '1 minute');
  v_valid_until timestamptz := date_trunc('milliseconds',clock_timestamp()+interval '1 day');
begin
  begin
    perform public.revoke_narmada_x_reviewer_key(
      'nx-hmac-test-reviewer','nx-hmac-test-key','nx-hmac-test-actor','nx-hmac-test-actor-key',
      'negative test','123e4567-e89b-42d3-a456-426614174010',
      null,null,null
    );
    raise exception 'SECURITY FAILURE: revoke RPC accepted a call without HMAC proof';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Invalid reviewer RPC proof frame%' then
      raise exception 'Unexpected revoke rejection (expected proof-frame rejection): %', v_message;
    end if;
  end;

  begin
    perform public.register_narmada_x_reviewer_key(
      'nx-hmac-test-reviewer','nx-hmac-test-key',
      E'-----BEGIN PUBLIC KEY-----\\nZmFrZQ==\\n-----END PUBLIC KEY-----',
      false,false,v_valid_from,v_valid_until,
      'nx-hmac-test-actor','nx-hmac-test-actor-key','negative test',
      '123e4567-e89b-42d3-a456-426614174011',
      null,null,null
    );
    raise exception 'SECURITY FAILURE: register RPC accepted a call without HMAC proof';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Invalid reviewer RPC proof frame%' then
      raise exception 'Unexpected register rejection (expected proof-frame rejection): %', v_message;
    end if;
  end;

  begin
    perform public.rotate_narmada_x_reviewer_key(
      'nx-hmac-test-reviewer','nx-hmac-test-old-key','nx-hmac-test-new-key',
      E'-----BEGIN PUBLIC KEY-----\\nZmFrZQ==\\n-----END PUBLIC KEY-----',
      false,v_valid_from,v_valid_until,'nx-hmac-test-actor','nx-hmac-test-actor-key',
      'negative test','123e4567-e89b-42d3-a456-426614174012',
      '123e4567-e89b-42d3-a456-426614174013',
      null,null,null
    );
    raise exception 'SECURITY FAILURE: rotate RPC accepted a call without HMAC proof';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Invalid reviewer RPC proof frame%' then
      raise exception 'Unexpected rotate rejection (expected proof-frame rejection): %', v_message;
    end if;
  end;
end;
$$;

rollback;
