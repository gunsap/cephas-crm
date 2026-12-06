// Database client. Two back ends, one API:
//  * local (no VITE_SUPABASE_URL): the PostgreSQL database runs inside the browser (PGlite),
//    seeded with sample data and kept in IndexedDB. Used for the offline demo.
//  * supabase: the same schema runs on Supabase Postgres. Each call goes to public.crm_exec,
//    which binds the signed-in Supabase user and runs the statements in one transaction.
// Either way every query runs as the signed-in user under the `crm_app` grants, so
// row-level security and the business-rule triggers apply exactly as in any other client.
import type { PGlite } from '@electric-sql/pglite'
import type { SupabaseClient } from '@supabase/supabase-js'

const migrations = import.meta.glob('../../db/migrations/*.sql', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>
// 'sim' (test builds only) runs the Supabase code path against the in-browser database
export const MODE: 'local' | 'supabase' | 'sim' = import.meta.env.VITE_SUPABASE_URL ? 'supabase' : import.meta.env.MODE === 'sim' ? 'sim' : 'local'
export const REMOTE = MODE !== 'local'

const DB_NAME = 'cephas-crm-v4'
let pg: PGlite | null = null
let currentUser: string | null = null
export let persistent = false

const parsers = {
  1700: (v: string) => Number(v),   // numeric
  20: (v: string) => Number(v),     // bigint
  1082: (v: string) => v,           // date -> 'YYYY-MM-DD'
  1114: (v: string) => v,
  1184: (v: string) => v,
}

export type Progress = (msg: string, pct: number) => void

// The artifact host only serves known file types, so PGlite's .data / .tar.gz
// bundles are shipped under public/pg with a .wasm suffix and passed in explicitly.
const asset = (f: string) => new URL(`./pg/${f}`, document.baseURI)
let bundle: Promise<Blob> | null = null
// PGlite skips gunzip when the response says Content-Encoding: gzip, which breaks when the
// host compresses the transfer of an already-gzipped bundle ("File is corrupted"). So we fetch
// the bundle ourselves, make sure the bytes are gzip, and hand PGlite a blob: URL with no headers.
const bundles: Record<string, Promise<URL>> = {}
async function bundleUrl(file: string) {
  const r = await fetch(asset(file))
  if (!r.ok) throw new Error(`Database extension failed to load (${r.status})`)
  let bytes: Blob = await r.blob()
  const head = new Uint8Array(await bytes.slice(0, 2).arrayBuffer())
  if (!(head[0] === 0x1f && head[1] === 0x8b)) bytes = await new Response(bytes.stream().pipeThrough(new CompressionStream('gzip'))).blob()
  return new URL(URL.createObjectURL(bytes))
}
const ext = (e: any, file: string) => ({ ...e, setup: async (p: any, o: any) => ({ ...(await e.setup(p, o)), bundlePath: await (bundles[file] ??= bundleUrl(file)) }) })
async function open(dataDir?: string, loadDataDir?: Blob) {
  const [{ PGlite }, { pgcrypto }, { pg_trgm }] = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite/contrib/pgcrypto'), import('@electric-sql/pglite/contrib/pg_trgm')])
  bundle ??= fetch(asset('pglite-data.wasm')).then((r) => { if (!r.ok) throw new Error(`Database files failed to load (${r.status})`); return r.blob() })
  const fsBundle = await bundle
  return PGlite.create({ dataDir, loadDataDir, relaxedDurability: true, fsBundle, extensions: { pgcrypto: ext(pgcrypto, 'pgcrypto-tar-gz.wasm'), pg_trgm: ext(pg_trgm, 'pg_trgm-tar-gz.wasm') }, parsers } as any)
}

let initP: Promise<void> | null = null
let sb: SupabaseClient | null = null
export function initDb(progress: Progress) {
  if (MODE === 'supabase') return (initP ??= (async () => {
    progress('Connecting to the CRM database', 40)
    const { createClient } = await import('@supabase/supabase-js')
    sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
    persistent = true
    progress('Ready', 100)
  })())
  return (initP ??= initDbOnce(progress).catch(async (e) => {
    // A damaged or incompatible copy in this browser must never lock the user out:
    // remove it and rebuild the sample database from scratch, once.
    console.warn('Database start failed, rebuilding local copy', e)
    progress('Repairing the local database', 10)
    try { await pg?.close() } catch { /* ignore */ }
    pg = null
    await dropIdb()
    await initDbOnce(progress, true)
  }))
}
async function initDbOnce(progress: Progress, retry = false) {
  progress('Starting the database engine', 8)
  const idb = typeof indexedDB !== 'undefined' && !retry
  let exists = idb
  try { if (idb && indexedDB.databases) exists = (await indexedDB.databases()).some((d) => d.name?.endsWith(DB_NAME)) } catch { /* unknown: try opening */ }
  if (exists) {
    try {
      pg = await open(`idb://${DB_NAME}`)
      const r = await pg.query<{ r: string | null }>(`select to_regclass('crm.target_revisions')::text as r`)
      // complete only if the seed reached its last step (targets and their revisions)
      if (r.rows[0].r && (await pg.query<{ n: number }>(`select count(*)::int as n from crm.target_revisions`)).rows[0].n > 0) { await fixups(); persistent = true; progress('Ready', 100); return }
      await pg.close()
    } catch { pg = null }
    await dropIdb()
  }
  // First visit: build and seed in memory (fast), then copy the finished database
  // into IndexedDB in one step so later visits open instantly.
  const mem = await open()
  pg = mem
  await buildDatabase(progress)
  if (idb) {
    try {
      progress('Saving the database in this browser', 99)
      const dump = await mem.dumpDataDir('gzip')
      const disk = await open(`idb://${DB_NAME}`, dump as Blob)
      await disk.query('select 1')
      pg = disk; persistent = true
      await mem.close()
    } catch { pg = mem; persistent = false }
  }
  progress('Ready', 100)
}

// Small data corrections applied to copies saved by earlier versions (keeps the viewer's own changes)
async function fixups() {
  await pg!.exec(`update crm.users set full_name = 'Immanuel Thangaiah' where email = 'md@cephas.demo' and full_name = 'Thomas Abraham'`)
}

function dropIdb() {
  return Promise.all([`/pglite/${DB_NAME}`, DB_NAME].map((n) => new Promise<void>((res) => {
    try { const r = indexedDB.deleteDatabase(n); r.onsuccess = r.onerror = r.onblocked = () => res() } catch { res() }
  })))
}

async function buildDatabase(progress: Progress) {
  const files = Object.keys(migrations).sort()
  let i = 0
  for (const f of files) {
    progress(`Applying schema ${f.split('/').pop()}`, 12 + Math.round((i++ / files.length) * 28))
    await pg!.exec(await migrations[f]())
  }
  if (MODE === 'sim') for (const sql of await simSetup()) await pg!.exec(sql)
  const steps: Record<string, number> = { users: 45, products: 50, customers: 56, leads: 62, opportunities: 74, orders: 84, activities: 90, targets: 95, done: 98 }
  // @ts-ignore — plain JS module shared with the Node build/test scripts
  const { seed } = await import('./seed.js')
  await seed(pg, { today: new Date(), log: (m: string) => progress(`Loading sample data: ${m}`, steps[m] ?? 60) })
  if (MODE === 'sim') await pg!.exec(`set app.seeding = 'on'; select crm.set_password(id, 'Cephas@2026') from crm.users; reset app.seeding;`)
}

// Deletes this browser's copy; the next page load rebuilds the sample data
export async function resetDatabase(progress: Progress) {
  progress('Removing the database from this browser', 50)
  try { await pg?.close() } catch { /* already closed */ }
  pg = null; initP = null
  await dropIdb()
}

export function setSessionUser(id: string | null) { currentUser = id }  // local mode
export function getSessionUser() { return currentUser }

// Superuser access is used only for authentication (like an auth server would)
export async function sys<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pg!.query<T>(sql, params)).rows
}

type Tx = { query: <T = any>(sql: string, params?: unknown[]) => Promise<T[]> }

export async function tx<T>(fn: (t: Tx) => Promise<T>, readOnly = false): Promise<T> {
  if (!currentUser) throw new Error('Not signed in')
  if (REMOTE) return remoteTx(fn, readOnly)
  try {
    return await pg!.transaction(async (t) => {
      if (readOnly) await t.exec('set transaction read only')
      await t.query(`select set_config('app.user_id', $1, true)`, [currentUser])
      await t.exec('set local role crm_app')
      return fn({ query: async (sql, params = []) => (await t.query<any>(sql, params as any[])).rows })
    })
  } catch (e: any) {
    throw new Error(friendly(e))
  }
}

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (REMOTE) { if (!currentUser) throw new Error('Not signed in'); return (await rpc([{ sql, params: params.map(enc) }], false))[0] }
  return tx((t) => t.query<T>(sql, params))
}
// Read-only, row-level-secured query (used by the AI Copilot: it can never change data
// and only sees what the signed-in user may see)
export async function readOnly<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (REMOTE) return (await rpc([{ sql: `set local statement_timeout = '8s'` }, { sql, params: params.map(enc) }], true))[1]
  return tx(async (t) => { await t.query(`set local statement_timeout = '8s'`); return t.query<T>(sql, params) }, true)
}
export async function one<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(sql, params))[0]
}

// ---------------------------------------------------------------- remote (Supabase) transport
type Stmt = { sql: string; params?: unknown[] }
const REF = Symbol('ref')
// Values are sent as Postgres text (or null); the server quotes them, and Postgres types them by context.
function enc(v: unknown): unknown {
  if (v === null || v === undefined) return null
  if (typeof v === 'object' && (v as any)[REF]) return { $ref: (v as any)[REF] }
  if (v instanceof Uint8Array) return '\\x' + Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')
  if (v instanceof Date) return v.toISOString()
  if (Array.isArray(v)) return '{' + v.map((x) => (x === null || x === undefined ? 'NULL' : '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"')).join(',') + '}'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
async function rpc(stmts: Stmt[], readOnly: boolean): Promise<any[][]> {
  try {
    if (MODE === 'sim') {
      return await pg!.transaction(async (t) => {
        await t.query(`select set_config('request.jwt.claims', json_build_object('sub', auth_user_id, 'role', 'authenticated')::text, true) from crm.users where id = $1`, [currentUser])
        await t.exec('set local role authenticated')
        return (await t.query<{ r: any[][] }>(`select public.crm_exec($1::jsonb, $2) as r`, [JSON.stringify(stmts), readOnly])).rows[0].r
      })
    }
    const { data, error } = await sb!.rpc('crm_exec', { stmts, read_only: readOnly })
    if (error) throw error
    return data as any[][]
  } catch (e: any) {
    if (MODE === 'sim') console.error('crm_exec failed:', e?.message, '|', stmts.map((x) => x.sql.replace(/\s+/g, ' ').slice(0, 160)).join(' ;; '))
    if (MODE === 'supabase' && /JWT|not linked|not signed in/i.test(e?.message || '')) window.dispatchEvent(new Event('crm-signed-out'))
    throw new Error(friendly(e))
  }
}
// A transaction is sent as one batch. While the callback runs, results are placeholders: a value
// read from them (e.g. the id returned by an insert) can be passed on as a parameter and is filled
// in by the server, and the callback's return value is resolved once the batch has run.
async function remoteTx<T>(fn: (t: Tx) => Promise<T>, readOnly: boolean): Promise<T> {
  const stmts: Stmt[] = []
  const row = (k: number, r: number) => new Proxy({}, { get: (_o, c) => (c === 'then' || typeof c === 'symbol' ? undefined : { [REF]: [k, r, c] }) })
  const rows = (k: number) => new Proxy([] as any[], {
    get: (o, p) => {
      if (p === Symbol.iterator) return function* () { for (let r = 0; ; r++) yield row(k, r) }
      if (typeof p === 'string' && /^\d+$/.test(p)) return row(k, Number(p))
      if (p === 'then') return undefined
      return (o as any)[p]
    },
  })
  const out = await fn({ query: async (sql, params = []) => { stmts.push({ sql, params: params.map(enc) }); return rows(stmts.length - 1) as any } })
  const res = stmts.length ? await rpc(stmts, readOnly) : []
  const resolve = (v: any): any => (v && typeof v === 'object' && v[REF] ? res[v[REF][0]]?.[v[REF][1]]?.[v[REF][2]] : v)
  return resolve(out)
}
// bytea comes back from the server as '\x…' text
export function bytes(v: any): Uint8Array {
  if (v instanceof Uint8Array) return v
  const h = String(v).replace(/^\\x/, '')
  const out = new Uint8Array(h.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16)
  return out
}

// ---------------------------------------------------------------- sign-in
export type Session = { user: any; perms: string[] }
const PROFILE = `select u.id, u.full_name, u.email, u.title, u.role_code, r.name as role_name, u.avatar_color, u.manager_id,
       array(select permission_code from crm.role_permissions rp where rp.role_code = u.role_code) as perms
  from crm.users u join crm.roles r on r.code = u.role_code`
const toSession = (rows: any[]): Session | null => { if (!rows[0]) return null; const { perms, ...user } = rows[0]; currentUser = user.id; return { user, perms } }
const LS = 'crm.session'
const ls = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } } }

export async function signIn(email: string, password: string): Promise<Session> {
  if (MODE === 'supabase') {
    const { error } = await sb!.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (error) throw new Error(/invalid/i.test(error.message) ? 'The e-mail or password is not correct.' : error.message)
    const s = await restoreSession()
    if (!s) { await sb!.auth.signOut(); throw new Error('This login is not linked to an active CRM user. Ask your CRM administrator.') }
    return s
  }
  if (MODE === 'sim') {
    const r = await sys(`select u.id from crm.users u join auth.users a on a.id = u.auth_user_id where lower(a.email) = lower($1) and a.encrypted_password = crypt($2, a.encrypted_password) and u.is_active`, [email.trim(), password])
    if (!r[0]) throw new Error('The e-mail or password is not correct.')
    ls.set(LS, r[0].id)
    return (await restoreSession())!
  }
  const [{ t }] = await sys<{ t: string }>(`select crm.authenticate($1, $2)::text as t`, [email, password])
  ls.set(LS, t)
  return (await restoreSession())!
}

export async function restoreSession(): Promise<Session | null> {
  try {
    if (MODE === 'supabase') {
      const { data } = await sb!.auth.getSession()
      if (!data.session) return null
      currentUser = 'pending'
      return toSession(await q(`${PROFILE} where u.id = crm.uid()`))
    }
    const tok = ls.get(LS)
    if (!tok || !/^[0-9a-f-]{36}$/.test(tok)) return null
    if (MODE === 'sim') { currentUser = tok; return toSession(await q(`${PROFILE} where u.id = crm.uid()`)) }
    return toSession(await sys(`${PROFILE} where u.id = crm.resolve_session($1)`, [tok]))
  } catch { currentUser = null; return null }
}

export async function signOut() {
  if (MODE === 'supabase') await sb!.auth.signOut().catch(() => {})
  else if (MODE === 'local') { const t = ls.get(LS); if (t) await sys(`delete from crm.sessions where token = $1`, [t]).catch(() => {}) }
  ls.set(LS, ''); currentUser = null
}

// Test builds: a stand-in for Supabase Auth so the remote code path can run in the browser
async function simSetup() {
  const auth = await import('../../db/test/auth_shim.sql?raw')
  const gw = await import('../../db/supabase/010_auth_gateway.sql?raw')
  return [auth.default, gw.default]
}

function friendly(e: any): string {
  const m: string = e?.message || String(e)
  if (/Failed to fetch|NetworkError|Load failed/.test(m)) return 'The CRM server could not be reached. Check your connection and try again.'
  if (/row-level security/.test(m)) return 'You do not have access to change this record.'
  if (/violates foreign key/.test(m)) return 'This record is referenced by other records and cannot be changed this way.'
  if (/customers_no_dup/.test(m)) return 'A customer with the same name already exists in this country.'
  if (/leads_check/.test(m)) return 'A disqualified lead needs a reason, and a converted lead needs a customer.'
  if (/activities_check/.test(m)) return 'Link the activity to a lead, customer or opportunity.'
  if (/duplicate key value/.test(m)) return 'A record with the same unique value already exists.'
  if (/null value in column "(\w+)"/.test(m)) return `The field "${m.match(/null value in column "(\w+)"/)![1].replace(/_/g, ' ')}" is required.`
  if (/check constraint "(\w+)"/.test(m)) return `A value failed validation (${m.match(/check constraint "(\w+)"/)![1].replace(/_/g, ' ')}).`
  return m
}

// Test builds only (vite build --mode test): lets the browser check script query as a user
if (import.meta.env.MODE === 'test' || import.meta.env.MODE === 'sim') (globalThis as any).__crmTest = { q, setSessionUser, sys, tx, readOnly, MODE }
