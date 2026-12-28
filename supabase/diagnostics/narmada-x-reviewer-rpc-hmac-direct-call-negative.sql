-- STAGING-ONLY negative smoke test for direct service_role RPC calls without HMAC proof.
-- Requires migration 202612280006 and the three RPC signatures to be installed.
-- This test performs no intended writes. Each call must fail specifically while building
-- the mandatory proof frame, before actor authorization or reviewer-key state is reached.
-- Run as a privileged SQL operator; the test switches to service_role for the RPC calls.

begin;
set local role service_role;

do $$
declare
  v_message text;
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
      E'-----BEGIN PUBLIC KEY-----\nZmFrZQ==\n-----END PUBLIC KEY-----',
      false,false,now(),now()+interval '1 day',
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
      E'-----BEGIN PUBLIC KEY-----\nZmFrZQ==\n-----END PUBLIC KEY-----',
      false,now(),now()+interval '1 day','nx-hmac-test-actor','nx-hmac-test-actor-key',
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
