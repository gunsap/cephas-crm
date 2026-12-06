// Database client. In this demo build the PostgreSQL database runs inside the
// browser (PGlite) and is persisted to IndexedDB; in production the same SQL
// migrations run on Supabase Postgres and these calls become RPC/REST calls.
// Every query runs as the signed-in user under the `crm_app` role, so
// row-level security and the business-rule triggers apply to the UI exactly
// as they would to any other client.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
// @ts-ignore — plain JS module shared with the Node build/test scripts
import { seed } from './seed.js'

const migrations = import.meta.glob('../../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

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
  bundle ??= fetch(asset('pglite-data.wasm')).then((r) => { if (!r.ok) throw new Error(`Database files failed to load (${r.status})`); return r.blob() })
  const fsBundle = await bundle
  return PGlite.create({ dataDir, loadDataDir, relaxedDurability: true, fsBundle, extensions: { pgcrypto: ext(pgcrypto, 'pgcrypto-tar-gz.wasm'), pg_trgm: ext(pg_trgm, 'pg_trgm-tar-gz.wasm') }, parsers } as any)
}

let initP: Promise<void> | null = null
export function initDb(progress: Progress) {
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
    await pg!.exec(migrations[f])
  }
  const steps: Record<string, number> = { users: 45, products: 50, customers: 56, leads: 62, opportunities: 74, orders: 84, activities: 90, targets: 95, done: 98 }
  await seed(pg, { today: new Date(), log: (m: string) => progress(`Loading sample data: ${m}`, steps[m] ?? 60) })
}

// Deletes this browser's copy; the next page load rebuilds the sample data
export async function resetDatabase(progress: Progress) {
  progress('Removing the database from this browser', 50)
  try { await pg?.close() } catch { /* already closed */ }
  pg = null; initP = null
  await dropIdb()
}

export function setSessionUser(id: string | null) { currentUser = id }
export function getSessionUser() { return currentUser }

// Superuser access is used only for authentication (like an auth server would)
export async function sys<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pg!.query<T>(sql, params)).rows
}

type Tx = { query: <T = any>(sql: string, params?: unknown[]) => Promise<T[]> }

export async function tx<T>(fn: (t: Tx) => Promise<T>, readOnly = false): Promise<T> {
  if (!currentUser) throw new Error('Not signed in')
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
  return tx((t) => t.query<T>(sql, params))
}
// Read-only, row-level-secured query (used by the AI Copilot: it can never change data
// and only sees what the signed-in user may see)
export async function readOnly<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return tx(async (t) => { await t.query(`set local statement_timeout = '8s'`); return t.query<T>(sql, params) }, true)
}
export async function one<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(sql, params))[0]
}

function friendly(e: any): string {
  const m: string = e?.message || String(e)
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
if (import.meta.env.MODE === 'test') (globalThis as any).__crmTest = { q, setSessionUser, sys }
