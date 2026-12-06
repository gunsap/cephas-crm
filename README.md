# Cephas Group Sales CRM

B2B sales CRM for Cephas Medical Pvt Ltd (medical devices, medical plastics) and
Cephas Safe Tech (industrial safety gloves). All records in the demo are sample data.

## Layout

| Path | What it is |
|---|---|
| `db/migrations/001_core_schema.sql` | Every table: customers (one master, one ID), per-category relationships, leads, opportunities, credits, samples, quotations (versioned), orders, activities, targets, audit, outbox |
| `db/migrations/002_business_rules.sql` | Business rules as triggers and functions: lead workflow, duplicate checks, round-robin, conversion, stage rules, 100% credit split, quotation approval, target guard and revision history, auth |
| `db/migrations/003_security_and_analytics.sql` | Row-level security for every table, the credit-based views `v_revenue` / `v_pipeline`, and `crm.kpis()` shared by every dashboard |
| `db/migrations/004_reference_data.sql` | Roles, permissions, settings, currencies, companies, categories, attributes, pipelines, lead sources |
| `db/migrations/005_feedback_and_files.sql` | Customer feedback, file storage |
| `src/db/seed.js` | Deterministic sample data generator (all rows flagged `is_sample`) |
| `src/lib/analytics.ts` | One analytics layer used by MD, manager, executive and category dashboards |
| `src/pages/*` | Screens |
| `scripts/test-rules.mjs` | 34 end-to-end business-rule tests (`node scripts/test-rules.mjs`) |

## Run locally

```bash
npm install
npm run dev          # http://localhost:5173, database runs in the browser (PGlite)
npm run build        # production bundle in dist/
node scripts/test-rules.mjs
```

Demo logins: `md@cephas.demo`, `salesmanager@cephas.demo`, `exec1@cephas.demo` … `exec6@cephas.demo`,
`marketing@cephas.demo`, `crmadmin@cephas.demo`, `admin@cephas.demo`; password `Cephas@2026`.

## Production (Supabase + Vercel)

- `npm run build` (used by Vercel) reads `.env.production` and talks to the Supabase project in it.
  `npm run build:demo` builds the offline demo, with the database inside the browser (used for the claude.ai artifact).
- Supabase schema: `db/migrations/*.sql`, then `db/supabase/010_auth_gateway.sql`.
  `db/supabase/sample-data.sql` (made by `node scripts/export-sample-data.mjs`) replaces all CRM data with the sample set.
- Sign-in is Supabase Auth. A CRM user is linked to an Auth account by `crm.users.auth_user_id`;
  setting a password in Administration creates or updates that account (`crm.set_password`).
- The browser calls one function, `public.crm_exec`, which binds the signed-in user, then runs the statements
  in one transaction as the restricted role `crm_gateway`. Row-level security and every business-rule trigger apply.
  `node scripts/test-gateway.mjs` checks identity, role escapes, batching and rules.
- `vite build --mode sim` runs the Supabase code path against the in-browser database, for browser tests.
