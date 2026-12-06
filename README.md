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

## Going to production (Supabase)

1. Create a Supabase project and run `db/migrations/*.sql` in order.
2. Map `crm.uid()` to `auth.uid()` and the `crm_app` role to `authenticated`; replace `crm.authenticate` with Supabase Auth.
3. Replace `src/db/client.ts` `q()` with Supabase RPC / PostgREST calls (the SQL and RLS stay the same).
4. Delete sample rows: `delete … where is_sample` per table, then load real masters and customers.
5. Integrations read from `crm.integration_outbox` (ERP, e-mail, WhatsApp, website / IndiaMART webhooks).
