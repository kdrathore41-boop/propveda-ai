# PropVeda AI MVP v1.4.1

PropVeda AI is an evidence-first **Property Intelligence Platform**. It is designed to move beyond listings by connecting property identity, evidence, verification, risk/decision context and buyer requirements in one workflow.

## Core architecture

**Property Identity → Evidence Graph → Verification → Property Intelligence → Risk/Decision → Report**

**Buyer Input → Buyer Intelligence → Explainable Matching → Discovery → Compare → AI Decision Support**

## v1.4.1 capabilities
- Property Intelligence and evidence coverage.
- Verification workspace with explicit result states and audit events.
- Evidence snapshots, provenance and timeline layers.
- Buyer profile storage with budget, location, type, purpose, size, priorities, deal-breakers and risk preference.
- Natural-language buyer discovery for Hindi/Hinglish/English queries.
- Explainable matching using location, type, budget, size, purpose, preferences and evidence availability.
- Controlled discovery sorting: relevant, price ascending, size, recently updated and evidence availability.
- Buyer activity signals: SEARCH, VIEW, SAVE, COMPARE, ENQUIRY and CONSULTATION. Activity is a signal, not proof of purchase intent.
- Side-by-side property comparison using recorded facts and evidence coverage; it does not select a winner.
- Public buyer lead capture with explicit callback consent, Barela / Katangi / both / undecided project preference, and budget / purpose / location / property type / timeline / site-visit qualification.
- Token-protected lead inbox for CRM follow-up and lead status tracking.
- Optional WhatsApp Cloud API template notification to an admin number; requires deployment environment configuration and an approved Meta template.

## Evidence rules
- **NO EVIDENCE ≠ NEGATIVE EVIDENCE.**
- Missing, stale, unresolved or conflicting evidence is surfaced as a verification gap.
- Confidence describes the available evidence state; it is not a guarantee of title, value, safety or future returns.
- GIS-derived distances are contextual intelligence, not authoritative ownership, boundary or zoning evidence.
- Government/public-source connectors remain authorized/manual scaffolds unless a technically verified integration is actually implemented.
- Provider-submitted information is not automatically verified.

## API highlights
- `GET /api/health`
- `GET /api/readiness`
- `GET /api/properties/:id/intelligence`
- `GET /api/properties/:id/verification-workspace`
- `GET /api/schemes/:schemeId/evidence-graph` (scheme-level evidence only; not individual-plot ownership verification)
- `GET /api/buyers/:buyerId`
- `POST /api/buyers`
- `POST /api/buyers/query`
- `POST /api/buyers/:buyerId/activity`
- `GET /api/buyers/:buyerId/activity`
- `GET /api/discovery?q=...&sort=relevant`
- `POST /api/matching/explain`
- `POST /api/compare`

## Scheme-level evidence graph (JDA Scheme 6)

- `GET /api/schemes/jda-scheme-6-sanjeevni-nagar/evidence-graph`
- Returns the scheme node, recorded evidence, source checks and open verification gaps.
- The scheme node exposes `schemeLevelVerification`, `developmentStatusEvidenceStatus`, `individualPlotVerification` and `buyDecision` so consumers can display provenance and decision limits together.
- Missing optional evidence, source-check or gap arrays are handled as empty collections by the graph builder; malformed records without a scheme identity are rejected.
- The current Sanjeevni Nagar entry is based on a user-provided transcription and is marked `RECORDED_NOT_INDEPENDENTLY_VERIFIED` with LOW confidence.
- The graph currently reports 2 unavailable source checks and 6 open verification gaps.
- Scheme-level information does **not** verify an individual plot, its khasra mapping, allotment, title or ownership. Individual plot verification remains `NOT_STARTED`.
- `NO EVIDENCE` must never be interpreted as `NEGATIVE EVIDENCE`.

## Runtime and storage

Node.js 18+ is required.

```bash
npm install
npm start
```

**Current persistence boundary (16 Dec 2026):**
- Public lead submissions and site visits use Supabase Postgres when both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured on the backend.
- The backend-only service-role key is used for database requests. The two tables, `public.lead_submissions` and `public.site_visits`, have Row Level Security enabled and no anon/authenticated policies.
- If both Supabase environment variables are absent, the lead/site-visit adapter falls back to the existing JSON storage. Legacy JSON leads and visits are imported only when the Supabase lead table is empty.
- This is a **partial persistence migration**, not a full database migration. Other application modules may still use JSON storage.

Before production customer use, complete persistence migration for remaining modules as appropriate, configure and test database backups and restore, review authentication/authorization and rate limits, and add monitoring, audit controls and appropriate file-upload controls. Do not expose the service-role key or admin tokens in frontend code or commit them to GitHub.

## Verification status
The package has passed the included **30/30 static smoke checks**. Dependency installation/live server execution was not completed in the packaging environment because `npm install` timed out; therefore deployment-environment runtime verification remains a deployment step, not a claimed local verification.
