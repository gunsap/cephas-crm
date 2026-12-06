import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { q } from '../db/client'
import { resolvePeriod, type PeriodKey } from './period'

export type User = { id: string; full_name: string; email: string; title: string; role_code: string; role_name: string; avatar_color: string; manager_id: string | null }
export type Category = { id: string; code: string; name: string; color: string; unit_label: string; company_id: string }
export type Company = { id: string; code: string; name: string; short_name: string }
export type Exec = { id: string; full_name: string; email: string; avatar_color: string; title: string; role_code: string; is_active: boolean }
export type Route = { page: string; id?: string; tab?: string; params?: Record<string, any> }
export type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string }

type Filters = { period: PeriodKey; custom: { from: string; to: string }; companyId: string; categoryId: string; execId: string }

type Ctx = {
  user: User; perms: Set<string>; can: (p: string) => boolean
  categories: Category[]; companies: Company[]; execs: Exec[]; allUsers: Exec[]
  filters: Filters; setFilters: (f: Partial<Filters>) => void
  range: { from: string; to: string; label: string }
  scopeCategories: string[] | null          // categories in scope for the global company/category selector
  route: Route; go: (r: Route | string) => void
  toast: (text: string, kind?: Toast['kind']) => void; toasts: Toast[]
  version: number; bump: () => void
  theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void
  logout: () => void
  drawer: ReactNode | null; openDrawer: (n: ReactNode | null) => void
}
const AppCtx = createContext<Ctx>(null as any)
export const useApp = () => useContext(AppCtx)

const store = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* storage unavailable */ } },
}
export { store }

export function AppProvider({ user, perms, onLogout, children }: { user: User; perms: string[]; onLogout: () => void; children: ReactNode }) {
  const [categories, setCats] = useState<Category[]>([])
  const [companies, setCos] = useState<Company[]>([])
  const [allUsers, setUsers] = useState<Exec[]>([])
  const [filters, setF] = useState<Filters>(() => {
    const saved = store.get('crm.filters')
    const base: Filters = { period: 'fytd', custom: { from: '', to: '' }, companyId: 'all', categoryId: 'all', execId: 'all' }
    try { return saved ? { ...base, ...JSON.parse(saved) } : base } catch { return base }
  })
  const [route, setRoute] = useState<Route>(() => ({ page: (location.hash || '').replace('#', '') || 'dashboard' }))
  const [toasts, setToasts] = useState<Toast[]>([])
  const [version, setVersion] = useState(0)
  const [drawer, setDrawer] = useState<ReactNode | null>(null)
  const [theme, setThemeS] = useState<'light' | 'dark'>(() => (store.get('crm.theme') as any) || (matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const tid = useRef(0)

  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); store.set('crm.theme', theme) }, [theme])
  useEffect(() => {
    ;(async () => {
      setCats(await q(`select id, code, name, color, unit_label, company_id from crm.product_categories where is_active order by sort`))
      setCos(await q(`select id, code, name, short_name from crm.companies where is_active order by name`))
      setUsers(await q(`select id, full_name, email, avatar_color, title, role_code, is_active from crm.users order by full_name`))
    })()
  }, [version])
  useEffect(() => {
    const on = () => { const p = location.hash.replace('#', ''); if (p && p !== route.page) setRoute({ page: p }) }
    addEventListener('hashchange', on); return () => removeEventListener('hashchange', on)
  }, [route.page])

  const can = useCallback((p: string) => perms.includes(p), [perms])
  const setFilters = useCallback((f: Partial<Filters>) => setF((o) => { const n = { ...o, ...f }; store.set('crm.filters', JSON.stringify(n)); return n }), [])
  const go = useCallback((r: Route | string) => {
    const nr = typeof r === 'string' ? { page: r } : r
    setRoute(nr); setDrawer(null)
    try { if (location.hash !== '#' + nr.page) history.replaceState(null, '', '#' + nr.page) } catch { /* sandboxed */ }
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
  }, [])
  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = ++tid.current
    setToasts((t) => [...t, { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6500 : 3500)
  }, [])
  const bump = useCallback(() => setVersion((v) => v + 1), [])
  const range = useMemo(() => resolvePeriod(filters.period, filters.custom), [filters.period, filters.custom])
  const execs = useMemo(() => allUsers.filter((u) => u.role_code === 'sales_exec' && u.is_active), [allUsers])
  const scopeCategories = useMemo(() => {
    if (filters.categoryId !== 'all') return [filters.categoryId]
    if (filters.companyId !== 'all') return categories.filter((c) => c.company_id === filters.companyId).map((c) => c.id)
    return null
  }, [filters.categoryId, filters.companyId, categories])

  const value: Ctx = {
    user, perms: new Set(perms), can, categories, companies, execs, allUsers, filters, setFilters, range, scopeCategories,
    route, go, toast, toasts, version, bump, theme, setTheme: setThemeS, logout: onLogout, drawer, openDrawer: setDrawer,
  }
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

// Data hook: re-runs when deps or the global data version change
export function useQuery<T = any>(fn: () => Promise<T>, deps: unknown[] = []) {
  const { version } = useApp()
  const [state, setState] = useState<{ data: T | undefined; loading: boolean; error: string | null }>({ data: undefined, loading: true, error: null })
  const seq = useRef(0)
  const run = useCallback(() => {
    const id = ++seq.current
    setState((s) => ({ ...s, loading: true, error: null }))
    fn().then((data) => { if (id === seq.current) setState({ data, loading: false, error: null }) })
      .catch((e) => { if (id === seq.current) setState({ data: undefined, loading: false, error: e.message || String(e) }) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version])
  useEffect(() => { run() }, [run])
  return { ...state, reload: run }
}

// Mutation helper: runs fn, shows a toast, bumps the data version
export function useAction() {
  const { toast, bump } = useApp()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(true)
    try { const r = await fn(); if (ok) toast(ok); bump(); return r }
    catch (e: any) { toast(e.message || String(e), 'error'); return undefined }
    finally { setBusy(false) }
  }, [toast, bump])
  return { run, busy }
}

// Builds a consistent WHERE fragment for the global scope filters (rule 9: same filters everywhere)
export function scopeSql(scope: string[] | null, col = 'category_id', params: unknown[] = []) {
  if (!scope) return { sql: 'true', params }
  params.push(scope)
  return { sql: `${col} = any($${params.length}::uuid[])`, params }
}
