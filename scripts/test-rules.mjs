// End-to-end business-rule tests against the real schema (run: node scripts/test-rules.mjs)
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import { seed } from '../src/db/seed.js';
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
for (const f of fs.readdirSync('db/migrations').sort()) await db.exec(fs.readFileSync('db/migrations/' + f, 'utf8'));
await seed(db);
const U = Object.fromEntries((await db.query(`select email, id from crm.users`)).rows.map(r => [r.email.split('@')[0], r.id]));
let pass = 0, fail = 0;
async function as(user, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('app.user_id', $1, true)`, [U[user]]);
    await tx.exec(`set local role crm_app`);
    return fn(tx);
  });
}
async function ok(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '—', e.message); } }
async function rejects(name, fn, re) { try { await fn(); fail++; console.log('  ✗', name, '— expected an error'); } catch (e) { if (re && !re.test(e.message)) { fail++; console.log('  ✗', name, '— wrong error:', e.message); } else { pass++; console.log('  ✓', name, '→', e.message.slice(0, 90)); } } }
const eq = (a, b, m) => { if (String(a) !== String(b)) throw new Error(`${m}: ${a} != ${b}`); };

console.log('Authentication');
await ok('valid login returns a session', async () => { const t = (await db.query(`select crm.authenticate('exec1@cephas.demo','Cephas@2026') t`)).rows[0].t; eq((await db.query(`select crm.resolve_session($1) u`, [t])).rows[0].u, U.exec1, 'session'); });
await rejects('wrong password rejected', () => db.query(`select crm.authenticate('exec1@cephas.demo','nope')`), /Incorrect/);

console.log('Record-level visibility');
await ok('executive sees only own/credited opportunities', () => as('exec1', async tx => {
  const r = (await tx.query(`select count(*)::int n, count(*) filter (where owner_id <> $1 and not crm.opp_credited(id))::int foreign from crm.opportunities`, [U.exec1])).rows[0];
  eq(r.foreign, 0, 'foreign rows'); if (r.n === 0) throw new Error('no rows');
}));
await ok('MD sees all opportunities', () => as('md', async tx => eq((await tx.query(`select count(*)::int n from crm.opportunities`)).rows[0].n, 230, 'count')));
await ok('manager sees team (all 6 executives)', () => as('salesmanager', async tx => eq((await tx.query(`select count(distinct owner_id)::int n from crm.leads`)).rows[0].n, 6, 'owners')));
await ok('executive cannot read other executives\' orders', () => as('exec2', async tx => eq((await tx.query(`select count(*)::int n from crm.sales_orders o where owner_id <> $1 and not crm.order_credited(o.id)`, [U.exec2])).rows[0].n, 0, 'n')));
await ok('executive cannot see audit log', () => as('exec2', async tx => eq((await tx.query(`select count(*)::int n from crm.audit_log`)).rows[0].n, 0, 'n')));

console.log('Lead rules');
const glv = (await db.query(`select id from crm.product_categories where code='GLV'`)).rows[0].id;
const med = (await db.query(`select id from crm.product_categories where code='MED'`)).rows[0].id;
const src = (await db.query(`select id from crm.lead_sources limit 1`)).rows[0].id;
await rejects('executive cannot create a lead for another executive', () => as('exec1', tx => tx.query(`insert into crm.leads(company_name, contact_person, country, category_id, source_id, owner_id) values ('Test Co','A','India',$1,$2,$3)`, [glv, src, U.exec2])), /yourself/);
await rejects('lead requires a primary executive (owner)', () => as('md', tx => tx.query(`insert into crm.leads(company_name, contact_person, country, category_id, source_id, owner_id) values ('Test Co','A','India',$1,$2,$3)`, [glv, src, U.marketing])), /primary executive/);
let leadId;
await ok('executive can sell any category (Medical Devices lead)', () => as('exec6', async tx => { leadId = (await tx.query(`insert into crm.leads(company_name, contact_person, country, category_id, source_id, owner_id, est_value, priority) values ('Zephyr Health Imports Ltd','Jane Doe','Kenya',$1,$2,$3, 900000, 'High') returning id, status, score`, [med, src, U.exec6])).rows[0]; eq(leadId.status, 'Assigned', 'auto status'); if (!leadId.score) throw new Error('no score'); leadId = leadId.id; }));
await rejects('invalid status jump (Assigned → Converted) rejected', () => as('exec6', tx => tx.query(`update crm.leads set status='Converted' where id=$1`, [leadId])), /cannot move/);
await rejects('disqualify needs a reason', () => as('exec6', tx => tx.query(`update crm.leads set status='Disqualified' where id=$1`, [leadId])), /check constraint|disqualify/i);
await rejects('executive cannot reassign a lead', () => as('exec6', tx => tx.query(`update crm.leads set owner_id=$2 where id=$1`, [leadId, U.exec1])), /reassign/);
await ok('duplicate detection finds similar names', () => as('exec6', async tx => { const r = (await tx.query(`select * from crm.find_duplicates('Zephyr Health Imports', null, null, null)`)).rows; if (!r.length) throw new Error('none'); }));
await ok('lead conversion creates account, contact and opportunity', () => as('exec6', async tx => {
  await tx.query(`update crm.leads set status='Contacted' where id=$1`, [leadId]);
  await tx.query(`update crm.leads set status='Qualified' where id=$1`, [leadId]);
  const r = (await tx.query(`select crm.convert_lead($1) r`, [leadId])).rows[0].r;
  if (!r.customer_id || !r.opportunity_id) throw new Error(JSON.stringify(r));
  eq((await tx.query(`select count(*)::int n from crm.customer_category_relationships where customer_id=$1`, [r.customer_id])).rows[0].n, 1, 'relationship');
  eq((await tx.query(`select sum(share_pct)::int n from crm.opportunity_credits where opportunity_id=$1`, [r.opportunity_id])).rows[0].n, 100, 'credit');
}));
await rejects('exact duplicate customer is blocked', () => as('md', tx => tx.query(`insert into crm.customers(legal_name, customer_type, country, owner_id) values ('Zephyr Health Imports', 'Importer', 'Kenya', $1)`, [U.exec6])), /Duplicate/);

console.log('Sales credit (no double counting)');
const opp = (await db.query(`select o.id, o.owner_id from crm.opportunities o join crm.opportunity_stages s on s.id=o.stage_id where o.owner_id=$1 and s.category_id is null and not s.is_won and not s.is_lost limit 1`, [U.exec1])).rows[0];
await rejects('split must total 100%', () => as('exec1', tx => tx.query(`select crm.set_opportunity_credits($1,$2)`, [opp.id, JSON.stringify([{ user_id: U.exec1, share_pct: 60 }, { user_id: U.exec2, share_pct: 60 }])])), /100%/);
await rejects('primary must keep a share', () => as('exec1', tx => tx.query(`select crm.set_opportunity_credits($1,$2)`, [opp.id, JSON.stringify([{ user_id: U.exec2, share_pct: 100 }])])), /primary/);
await ok('valid 70/30 split accepted', () => as('exec1', tx => tx.query(`select crm.set_opportunity_credits($1,$2)`, [opp.id, JSON.stringify([{ user_id: U.exec1, share_pct: 70 }, { user_id: U.exec2, share_pct: 30 }])])));
await ok('sum of executive revenue equals group revenue', () => as('md', async tx => {
  const r = (await tx.query(`select (select sum(revenue_inr) from crm.v_revenue) a, (select sum(total_inr) from crm.sales_orders where status<>'Cancelled') b`)).rows[0];
  if (Math.abs(Number(r.a) - Number(r.b)) > 1) throw new Error(`${r.a} vs ${r.b}`);
}));
await ok('KPI function: executive totals add up to the group', () => as('md', async tx => {
  const g = (await tx.query(`select crm.kpis('2026-04-01','2026-12-31') k`)).rows[0].k;
  let s = 0; for (const e of ['exec1','exec2','exec3','exec4','exec5','exec6']) s += Number((await tx.query(`select crm.kpis('2026-04-01','2026-12-31', null, $1) k`, [U[e]])).rows[0].k.revenue);
  if (Math.abs(s - Number(g.revenue)) > 6) throw new Error(`${s} vs ${g.revenue}`);
}));

console.log('Targets');
await rejects('executive cannot set targets', () => as('exec1', tx => tx.query(`select crm.save_targets($1,'x')`, [JSON.stringify([{ user_id: U.exec1, category_id: glv, month_start: '2026-12-01', amount_inr: 1 }])])), /Permission denied/);
await rejects('manager cannot set targets (MD only)', () => as('salesmanager', tx => tx.query(`select crm.save_targets($1,'x')`, [JSON.stringify([{ user_id: U.exec1, category_id: glv, month_start: '2026-12-01', amount_inr: 1 }])])), /Permission denied/);
await rejects('target revision needs a reason', () => as('md', tx => tx.query(`select crm.save_targets($1,'')`, [JSON.stringify([{ user_id: U.exec1, category_id: glv, month_start: '2026-12-01', amount_inr: 1 }])])), /reason/);
await ok('MD revises a target and history is recorded', () => as('md', async tx => {
  const before = (await tx.query(`select count(*)::int n from crm.target_revisions`)).rows[0].n;
  await tx.query(`select crm.save_targets($1,'Q3 push')`, [JSON.stringify([{ user_id: U.exec1, category_id: glv, month_start: '2026-12-01', amount_inr: 2500000 }])]);
  eq((await tx.query(`select count(*)::int n from crm.target_revisions`)).rows[0].n, before + 1, 'revision');
}));
await rejects('targets must be on the 1st of a month', () => as('md', tx => tx.query(`select crm.save_targets($1,'x')`, [JSON.stringify([{ user_id: U.exec1, category_id: glv, month_start: '2026-12-05', amount_inr: 1 }])])), /check/);

console.log('Opportunities, quotations, samples');
await rejects('Lost needs a loss reason', () => as('exec1', tx => tx.query(`update crm.opportunities set stage_id=(select id from crm.opportunity_stages where name='Lost' and category_id is null) where id=$1`, [opp.id])), /loss reason/);
const pls = (await db.query(`select id from crm.product_categories where code='PLS'`)).rows[0].id;
await rejects('category pipelines enforced (Plastics cannot use default stage)', () => as('md', tx => tx.query(`update crm.opportunities set stage_id=(select id from crm.opportunity_stages where name='Prospecting' and category_id is null) where category_id=$1`, [pls])), /pipeline/);
const qt = (await db.query(`select id from crm.quotations where status='Approval Pending' and owner_id in (select id from crm.users where role_code='sales_exec') limit 1`)).rows[0];
if (qt) {
  const qo = (await db.query(`select owner_id from crm.quotations where id=$1`, [qt.id])).rows[0].owner_id;
  const who = Object.keys(U).find(k => U[k] === qo);
  await rejects('quotation above authority cannot be sent unapproved', () => as(who, tx => tx.query(`update crm.quotations set status='Sent' where id=$1`, [qt.id])), /approved before/);
  await rejects('executive cannot approve', () => as(who, tx => tx.query(`update crm.quotations set status='Approved' where id=$1`, [qt.id])), /Permission denied/);
  await ok('manager approves, then executive sends', async () => { await as('salesmanager', tx => tx.query(`update crm.quotations set status='Approved' where id=$1`, [qt.id])); await as(who, tx => tx.query(`update crm.quotations set status='Sent' where id=$1`, [qt.id])); });
  await ok('revision creates v2 and supersedes v1', () => as(who, async tx => { const n = (await tx.query(`select crm.revise_quotation($1) id`, [qt.id])).rows[0].id; eq((await tx.query(`select version from crm.quotations where id=$1`, [n])).rows[0].version, 2, 'v'); }));
}
const smp = (await db.query(`select id, owner_id from crm.samples where status='Evaluation Pending' limit 1`)).rows[0];
const sw = Object.keys(U).find(k => U[k] === smp.owner_id);
await rejects('sample cannot close without evaluation result', () => as(sw, tx => tx.query(`update crm.samples set status='Approved', evaluation_result=null where id=$1`, [smp.id])), /evaluation/);
await rejects('activity must link to a record', () => as('exec1', tx => tx.query(`insert into crm.activities(activity_type, subject, due_at, owner_id) values ('Phone Call','x', now(), $1)`, [U.exec1])), /check constraint/);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
