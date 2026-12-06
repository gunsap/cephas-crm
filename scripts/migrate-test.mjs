import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
for (const f of fs.readdirSync('db/migrations').sort()) {
  try { await db.exec(fs.readFileSync('db/migrations/' + f, 'utf8')); console.log('ok', f); }
  catch (e) { console.error('FAIL', f, e.message, e.position, e.where); process.exit(1); }
}
console.log((await db.query("select count(*) from crm.product_families")).rows);
