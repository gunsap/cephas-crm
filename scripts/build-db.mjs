import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import { seed } from '../src/db/seed.js';
const t0 = Date.now();
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
for (const f of fs.readdirSync('db/migrations').sort()) await db.exec(fs.readFileSync('db/migrations/' + f, 'utf8'));
console.log('migrated', Date.now() - t0);
await seed(db, { log: (m) => console.log(m, Date.now() - t0) });
for (const t of ['customers','leads','opportunities','sales_orders','quotations','samples','activities','sales_targets','opportunity_credits']) {
  console.log(t, (await db.query(`select count(*)::int n from crm.${t}`)).rows[0].n);
}
console.log((await db.query(`select crm.fy_label(order_date) fy, round(sum(total_inr)/1e7,2) cr from crm.sales_orders where status<>'Cancelled' group by 1 order by 1`)).rows);
console.log((await db.query(`select u.full_name, round(sum(v.revenue_inr)/1e7,2) cr from crm.v_revenue v join crm.users u on u.id=v.user_id where v.order_date >= '2026-04-01' group by 1 order by 2 desc`)).rows);
console.log((await db.query(`select round(sum(amount_inr)/1e7,2) cr from crm.sales_targets where month_start >= '2026-04-01' and month_start < '2026-12-01'`)).rows);
if (process.argv[2]) { const blob = await db.dumpDataDir('gzip'); fs.writeFileSync(process.argv[2], Buffer.from(await blob.arrayBuffer())); console.log('dump', fs.statSync(process.argv[2]).size); }
