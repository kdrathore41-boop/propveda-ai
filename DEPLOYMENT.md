# PropVeda AI — Deployment Readiness v1.4.1

## Required environment
- Node.js 18+
- `npm install`
- `npm start`
- `PORT` (platform-provided value is preferred)
- `CORS_ORIGIN` set to the exact production frontend origin rather than `*` for production use

## Health endpoints
- `/api/health`
- `/api/readiness`
- `/api/sources/health`
- `/api/connectors`

## Buyer / discovery endpoints
- `/api/buyers`
- `/api/buyers/query`
- `/api/buyers/:buyerId/activity`
- `/api/discovery`
- `/api/matching/explain`
- `/api/compare`

## Property Intelligence
- `/api/properties/:id/intelligence`
- `/api/properties/:id/evidence/intelligence`
- `/api/properties/:id/evidence/conflicts`
- `/api/properties/:id/verification-workspace`
- `/api/properties/:id/report`

## Deployment boundary
Registered government/public sources are connector scaffolds unless an authorized, technically verified integration is added. Do not label manually collected, provider-derived or unverified information as authoritative.

## Current persistence architecture (16 Dec 2026)

The persistence migration is partial:
- `public.lead_submissions` stores public buyer leads.
- `public.site_visits` stores site visit records and updates.
- These tables are used through the backend Supabase REST adapter when both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured.
- Other application modules may still use the existing JSON data layer; do not assume the entire application has moved to Postgres.
- When both Supabase variables are absent, lead and site-visit storage falls back to the existing JSON files. Legacy leads and visits are imported only if the Supabase lead table is empty.

### Supabase setup
1. Run `supabase/migrations/202612160001_durable_leads_and_site_visits.sql` in the Supabase SQL Editor.
2. Ensure the backend service role has the required schema and table grants:

```sql
grant usage on schema public to service_role;

grant select, insert, update, delete
on table public.lead_submissions, public.site_visits
to service_role;
```

3. In the Render backend service, configure:
   - `SUPABASE_URL` = the project URL.
   - `SUPABASE_SERVICE_ROLE_KEY` = the Supabase service-role secret.
4. Keep the service-role key only in the backend's secret environment. Never place it in frontend files, public pages, screenshots, or GitHub.
5. After deployment, verify that a test lead and a test site visit can be created and updated, and that the expected rows appear in Supabase.

The migration enables Row Level Security on both tables and creates no anon/authenticated policies. Database access is intended to happen through the trusted backend service role only. Configure and test Supabase backup and restore procedures separately; successful writes do not by themselves prove that backups are enabled or recoverable.

## Authentication and lead intake
- Public form: `/buyer-intake.html`
- Admin inbox: `/lead-inbox.html`
- `POST /api/public/buyer-leads` validates contact and buying requirements, accepts `preferredProject` (`BARELA`, `KATANGI`, `BOTH`, or `NOT_SURE`; omitted legacy clients are recorded as `NOT_SPECIFIED`), requires explicit callback consent, stores the CRM contact + buyer profile + lead, and records a CRM/audit event.
- `GET /api/lead-inbox` and `PATCH /api/lead-inbox/:leadId` require `Authorization: Bearer <LEAD_ADMIN_TOKEN>`. Set `LEAD_ADMIN_TOKEN` in Render before using the inbox. Do not put this token in frontend source or send it to buyers.
- CRM contact lists, buyer profile lists/details, buyer activity, consultations and CRM event lists are also protected by `LEAD_ADMIN_TOKEN` because they can contain personal information. Public lead submissions remain available without the admin token but require explicit callback consent.
- `GET /api/lead-capture/status` reports whether WhatsApp and the protected inbox are configured without revealing credentials.
- The public form includes consent, basic validation, a honeypot and an in-memory rate limit. Review rate limiting and abuse protection before large-scale advertising. No automatic message is sent to the buyer.

## Optional WhatsApp Cloud API notifications
- Delivery requires `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ADMIN_PHONE`, `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, and optionally `WHATSAPP_TEMPLATE_LANGUAGE`. Configure the currently supported Graph API version in Meta.
- Create/approve a WhatsApp message template whose body has seven text placeholders, in this order: buyer name, mobile, max budget, purpose, location, buying timeline, site-visit preference. The server sends a template message to the configured admin recipient. Never commit access tokens to GitHub.
- If WhatsApp variables are missing, the lead is still saved in the CRM inbox and its notification state remains `NOT_CONFIGURED`; if Meta rejects or times out, the lead is saved and notification state is marked for retry. Do not treat a saved lead as proof the WhatsApp message was delivered.

## Verification note
GitHub Actions backend checks on `main` have passed, including Node.js syntax validation and the backend smoke suite (API security, dashboard admin-auth, decision-gate, and scheme evidence-graph checks). This confirms the committed code passed CI; it does **not** confirm the live Render runtime. After deployment, confirm `/api/health`, `/api/readiness`, the frontend, public buyer discovery, and an authenticated property-intelligence route from the deployed service.

Before production customer use, complete persistence migration for remaining modules as appropriate, configure and test database backups and restore, review authentication/authorization, rate limits, audit controls and monitoring, and validate file-upload controls.
