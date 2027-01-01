#!/usr/bin/env bash
set -euo pipefail

: "${PGPASSWORD:?PGPASSWORD must be set by the CI workflow}"
PSQL=(psql -h localhost -U postgres -d propveda_test -v ON_ERROR_STOP=1 -Atq)

"${PSQL[@]}" <<'SQL'
INSERT INTO public.lead_submissions(lead_id,payload)
VALUES ('lead-concurrent', jsonb_build_object('status','QUALIFIED'));

CREATE FUNCTION public.delay_concurrent_visit_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lead_id = 'lead-concurrent' THEN
    PERFORM pg_sleep(1);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER delay_concurrent_visit_insert
BEFORE INSERT ON public.site_visits
FOR EACH ROW EXECUTE FUNCTION public.delay_concurrent_visit_insert();
SQL

request="SELECT public.manage_site_visit(
  'SCHEDULE',
  'lead-concurrent',
  NULL,
  jsonb_build_object(
    'visitId','visit-concurrent',
    'project','Concurrent idempotency integration test',
    'scheduledAt',now()::text,
    'createdAt',now()::text,
    'updatedAt',now()::text
  ),
  NULL,
  'same-concurrent-request-key'
)->>'duplicate';"

"${PSQL[@]}" -c "$request" > /tmp/site-visit-retry-a.txt &
pid_a=$!
"${PSQL[@]}" -c "$request" > /tmp/site-visit-retry-b.txt &
pid_b=$!

wait "$pid_a"
wait "$pid_b"

result_a="$(tr -d '[:space:]' < /tmp/site-visit-retry-a.txt)"
result_b="$(tr -d '[:space:]' < /tmp/site-visit-retry-b.txt)"

if ! { [[ "$result_a" == "false" && "$result_b" == "true" ]] || [[ "$result_a" == "true" && "$result_b" == "false" ]]; }; then
  echo "Expected one fresh result and one duplicate; received '$result_a' and '$result_b'."
  exit 1
fi

count="$("${PSQL[@]}" -c "SELECT count(*) FROM public.site_visits WHERE lead_id='lead-concurrent' AND request_key='same-concurrent-request-key';" | tr -d '[:space:]')"
if [[ "$count" != "1" ]]; then
  echo "Expected exactly one visit for concurrent same-key requests; found $count."
  exit 1
fi

echo "PASS: concurrent same-key requests produced one visit (fresh=$([[ "$result_a" == "false" ]] && echo A || echo B), duplicate=$([[ "$result_a" == "true" ]] && echo A || echo B))."
