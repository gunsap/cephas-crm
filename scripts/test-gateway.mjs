// Tests the Supabase gateway (db/supabase) against PGlite with a stand-in Auth schema.
// run: node scripts/test-gateway.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import { seed } from '../src/db/seed.js';
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
for (const f of fs.readdirSync('db/migrations').sort()) await db.exec(fs.readFileSync('db/migrations/' + f, 'utf8'));
await db.exec(fs.readFileSync('db/test/auth_shim.sql', 'utf8'));
await db.exec(fs.readFileSync('db/supabase/010_auth_gateway.sql', 'utf8'));
await seed(db);
await db.exec(`set app.seeding = 'on'; select crm.set_password(id, 'Cephas@2026') from crm.users; reset app.seeding;`);
const U = Object.fromEntries((await db.query(`select email, id, auth_user_id from crm.users`)).rows.map(r => [r.email.split('@')[0], r]));
let pass = 0, fail = 0;
const enc = (v) => v === null || v === undefined ? null : typeof v === 'object' && v.$ref ? v : Array.isArray(v) ? '{' + v.map(x => '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + '}' : typeof v === 'object' ? JSON.stringify(v) : String(v);
async function gw(user, stmts, ro = false) {
  return db.transaction(async (t) => {
    if (user) await t.query(`select set_config('request.jwt.claims', json_build_object('sub', $1::text)::text, true)`, [U[user].auth_user_id]);
    await t.exec('set local role authenticated');
    return (await t.query(`select public.crm_exec($1::jsonb, $2) r`, [JSON.stringify(stmts.map(([sql, params = []]) => ({ sql, params: params.map(enc) }))), ro])).rows[0].r;
  });
}
async function ok(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '—', e.message); } }
async function rejects(name, fn, re) { try { await fn(); fail++; console.log('  ✗', name, '— expected an error'); } catch (e) { if (re && !re.test(e.message)) { fail++; console.log('  ✗', name, '— wrong error:', e.message); } else { pass++; console.log('  ✓', name, '→', e.message.slice(0, 90)); } } }
const eq = (a, b, m) => { if (String(a) !== String(b)) throw new Error(`${m}: ${a} != ${b}`); };

console.log('Identity');
await ok('gateway binds the signed-in user', async () => eq((await gw('exec1', [['select crm.uid() u']]))[0][0].u, U.exec1.id, 'uid'));
await rejects('no sign-in is refused', () => gw(null, [['select 1']]), /not linked/);
await ok('changing app.user_id cannot impersonate', async () => { const r = await gw('exec1', [[`select set_config('app.user_id', $1, true)`, [U.md.id]], ['select crm.uid() u, crm.my_role() r']]); eq(r[1][0].u, U.exec1.id, 'uid'); eq(r[1][0].r, 'sales_exec', 'role'); });
await ok('changing JWT claims cannot impersonate', async () => { const r = await gw('exec1', [[`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.md.auth_user_id })]], ['select crm.uid() u']]); eq(r[1][0].u, U.exec1.id, 'uid'); });
await rejects('DDL is refused', () => gw('exec1', [['drop table pg_temp.crm_session_ident']]), /syntax|owner|permission/i);
await rejects('cannot reset the role', () => gw('exec1', [[`select set_config('role', 'none', true)`]]), /security-definer|permission/i);
await rejects('cannot switch role', () => gw('exec1', [['set role postgres']]), /not allowed/);
await rejects('cannot switch role via set_config', () => gw('exec1', [[`select set_config('role', 'postgres', true)`]]), /security-definer|permission/i);
await rejects('cannot change session authorization', () => gw('exec1', [[`select set_config('session_authorization', 'postgres', true)`]]), /security-definer|permission|cannot/i);
await ok('statement timeout may be set', async () => { await gw('exec1', [[`set local statement_timeout = '8s'`], ['select 1']]); });
await ok('client SQL runs as crm_gateway, not a privileged role', async () => { const r = await gw('exec1', [['select current_user u']]); eq(r[0][0].u, 'crm_gateway', 'role'); });
await rejects('identity table cannot be changed', () => gw('exec1', [['update pg_temp.crm_session_ident set uid = $1', [U.md.id]]]), /permission/i);
await rejects('session cannot be re-bound', () => gw('exec1', [['select crm.bind_session()']]), /already bound/);
await rejects('crm.authenticate is not callable', () => gw('exec1', [[`select crm.authenticate('md@cephas.demo','Cephas@2026')`]]), /permission/i);
await rejects('password hashes stay out of auth for clients', () => gw('exec1', [['select encrypted_password from auth.users']]), /permission/i);

console.log('Visibility matches direct RLS');
for (const u of ['exec1', 'salesmanager', 'md', 'marketing']) await ok(`${u}: opportunities and revenue`, async () => {
  const g = (await gw(u, [['select (select count(*) from crm.opportunities)::int o, (select coalesce(sum(revenue_inr),0)::numeric(18,2) from crm.v_revenue) r, (select count(*) from crm.leads)::int l']]))[0][0];
  const d = await db.transaction(async (t) => { await t.query(`select set_config('app.user_id', $1, true)`, [U[u].id]); await t.exec('set local role crm_app'); return (await t.query('select (select count(*) from crm.opportunities)::int o, (select coalesce(sum(revenue_inr),0)::numeric(18,2) from crm.v_revenue) r, (select count(*) from crm.leads)::int l')).rows[0]; });
  eq(g.o, d.o, 'opps'); eq(Number(g.r), Number(d.r), 'revenue'); eq(g.l, d.l, 'leads');
});

console.log('Parameters and batches');
await ok('values containing $1 and quotes are stored verbatim', async () => {
  const s = `O'Brien "$1" \\x $2 $$ ;`;
  const r = await gw('exec1', [[`select $1::text a, $2::int b`, [s, 7]]]); eq(r[0][0].a, s, 'text'); eq(r[0][0].b, 7, 'int');
});
await ok('arrays, nulls, jsonb and dates', async () => {
  const cats = (await db.query(`select array_agg(id) a from crm.product_categories`)).rows[0].a;
  const r = await gw('md', [[`select (select count(*) from crm.product_categories where id = any($1))::int n, $2::date d, $3 is null z, ($4::jsonb ->> 'k') j`, [cats, '2026-04-01', null, { k: 'v' }]]]);
  eq(r[0][0].n, 3, 'any'); eq(r[0][0].d, '2026-04-01', 'date'); eq(r[0][0].z, true, 'null'); eq(r[0][0].j, 'v', 'jsonb');
});
await ok('later statements use earlier results ($ref) in one transaction', async () => {
  const r = await gw('exec1', [
    [`insert into crm.customers(legal_name, customer_type, country, owner_id) values ($1,'End User','India',$2) returning id`, ['Gateway Test Pvt Ltd', U.exec1.id]],
    [`insert into crm.customer_contacts(customer_id, full_name, is_primary) values ($1,'Test Person',true)`, [{ $ref: [0, 0, 'id'] }]],
    [`select count(*)::int n from crm.customer_contacts where customer_id = $1`, [{ $ref: [0, 0, 'id'] }]]]);
  eq(r[2][0].n, 1, 'contact');
});
await ok('a failing statement rolls back the whole batch', async () => {
  try { await gw('exec1', [[`insert into crm.customers(legal_name, customer_type, country, owner_id) values ('Rollback Test Ltd','End User','India',$1)`, [U.exec1.id]], ['select 1/0']]); } catch { /* expected */ }
  eq((await db.query(`select count(*)::int n from crm.customers where legal_name = 'Rollback Test Ltd'`)).rows[0].n, 0, 'rolled back');
});
await rejects('read-only calls cannot write', () => gw('md', [[`update crm.app_settings set value = value`]], true), /read-only/);
await rejects('RLS still blocks: exec cannot edit settings', async () => { const r = await gw('exec1', [[`update crm.app_settings set value = '1' where key = 'target_alert_pct' returning key`]]); if (!r[0].length) throw new Error('row-level security: no rows'); }, /row-level|no rows/);
await rejects('business rules still apply: credit split must total 100%', () => gw('salesmanager', [[`select crm.set_opportunity_credits((select id from crm.opportunities limit 1), '[{"user_id":"${U.exec1.id}","share_pct":60}]'::jsonb)`]]), /100/);
await ok('bytea round trip', async () => { const r = await gw('exec1', [[`select $1::bytea b`, ['\\x00ff10']]]); eq(r[0][0].b, '\\x00ff10', 'hex'); });

console.log('Passwords in Auth');
await ok('admin password change updates Auth', async () => { await gw('admin', [[`select crm.set_password($1, 'NewPass#2027')`, [U.exec2.id]]]); eq((await db.query(`select encrypted_password = crypt('NewPass#2027', encrypted_password) ok from auth.users where id = $1`, [U.exec2.auth_user_id])).rows[0].ok, true, 'hash'); });
await rejects('exec cannot change another user\'s password', () => gw('exec1', [[`select crm.set_password($1, 'Hacked#2027')`, [U.md.id]]]), /Permission/);
await ok('new CRM user gets an Auth account', async () => {
  const r = await gw('admin', [[`insert into crm.users(full_name, email, role_code) values ('New Person','New.Person@cephas.demo','sales_exec') returning id`], [`select crm.set_password($1, 'Welcome#2027')`, [{ $ref: [0, 0, 'id'] }]], [`select auth_user_id is not null linked from crm.users where id = $1`, [{ $ref: [0, 0, 'id'] }]]]);
  eq(r[2][0].linked, true, 'linked');
});
await ok('deactivated users are refused', async () => { await db.query(`update crm.users set is_active = false where email = 'exec6@cephas.demo'`); try { await gw('exec6', [['select 1']]); throw new Error('allowed'); } catch (e) { if (!/not linked/.test(e.message)) throw e; } });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
