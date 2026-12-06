import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Bell, Bot, Boxes, Briefcase, Building2, CalendarDays, ChevronDown, ClipboardList, Contact, FileSpreadsheet, FlaskConical, Gauge, LayoutDashboard,
  LogOut, Megaphone, Menu, Moon, PackageCheck, Plus, Search, Settings, Sun, Swords, Target, Users, X, Factory, Stethoscope, Hand,
} from 'lucide-react'
import { useApp, useQuery } from './lib/app'
import { q } from './db/client'
import { Avatar, Badge, Drawer, Field, SampleBadge } from './components/ui'
import { Logo } from './main'
import { ago } from './lib/format'
import { ActivityForm, CustomerForm, LeadForm, OpportunityForm, SampleForm } from './components/forms'
import { QuotationEditor } from './components/quotation'
import { OrderForm } from './components/order'
import Dashboard from './pages/Dashboard'
import TeamDashboard from './pages/TeamDashboard'
import CategoryDashboard from './pages/CategoryDashboard'
import Leads from './pages/Leads'
import Accounts, { Account360 } from './pages/Accounts'
import Contacts from './pages/Contacts'
import Opportunities from './pages/Opportunities'
import Products from './pages/Products'
import Samples from './pages/Samples'
import Quotations from './pages/Quotations'
import Orders from './pages/Orders'
import Activities from './pages/Activities'
import Campaigns from './pages/Campaigns'
import Competitors from './pages/Competitors'
import Reports from './pages/Reports'
import Copilot from './pages/Copilot'
import Admin from './pages/Admin'
import Targets from './pages/Targets'

type NavItem = { key: string; label: string; icon: ReactNode; perm?: string; any?: string[] }
const NAV: { group?: string; items: NavItem[] }[] = [
  { items: [
    { key: 'dashboard', label: 'Executive Dashboard', icon: <LayoutDashboard size={17} /> },
    { key: 'team', label: 'Team Performance', icon: <Gauge size={17} />, perm: 'dashboard.team' },
    { key: 'targets', label: 'Sales Targets', icon: <Target size={17} />, any: ['targets.manage', 'targets.view'] },
  ] },
  { group: 'Product dashboards', items: [
    { key: 'cat-glv', label: 'Industrial Gloves', icon: <Hand size={17} /> },
    { key: 'cat-med', label: 'Medical Devices', icon: <Stethoscope size={17} /> },
    { key: 'cat-pls', label: 'Medical Plastics', icon: <Factory size={17} /> },
  ] },
  { group: 'Sell', items: [
    { key: 'leads', label: 'Leads', icon: <ClipboardList size={17} /> },
    { key: 'accounts', label: 'Accounts', icon: <Building2 size={17} /> },
    { key: 'contacts', label: 'Contacts', icon: <Contact size={17} /> },
    { key: 'opportunities', label: 'Opportunities', icon: <Briefcase size={17} /> },
    { key: 'products', label: 'Products', icon: <Boxes size={17} /> },
    { key: 'samples', label: 'Samples', icon: <FlaskConical size={17} /> },
    { key: 'quotations', label: 'Quotations', icon: <FileSpreadsheet size={17} /> },
    { key: 'orders', label: 'Sales Orders', icon: <PackageCheck size={17} /> },
    { key: 'activities', label: 'Activities', icon: <CalendarDays size={17} /> },
  ] },
  { group: 'Grow', items: [
    { key: 'campaigns', label: 'Campaigns', icon: <Megaphone size={17} /> },
    { key: 'competitors', label: 'Competitors', icon: <Swords size={17} /> },
    { key: 'reports', label: 'Reports', icon: <ClipboardList size={17} />, perm: 'reports.view' },
    { key: 'copilot', label: 'AI Copilot', icon: <Bot size={17} />, perm: 'copilot.use' },
    { key: 'admin', label: 'Administration', icon: <Settings size={17} />, any: ['admin.users', 'admin.masters', 'admin.settings', 'audit.view'] },
  ] },
]

export default function Shell() {
  const app = useApp()
  const { route, go, can, toasts, drawer, user } = app
  const [mobileNav, setMobileNav] = useState(false)
  const allowed = (i: NavItem) => (!i.perm || can(i.perm)) && (!i.any || i.any.some(can))
  const sales = user.role_code !== 'crm_admin'

  let page: ReactNode
  switch (route.page) {
    case 'dashboard': page = <Dashboard />; break
    case 'team': page = <TeamDashboard />; break
    case 'targets': page = <Targets />; break
    case 'cat-glv': page = <CategoryDashboard code="GLV" />; break
    case 'cat-med': page = <CategoryDashboard code="MED" />; break
    case 'cat-pls': page = <CategoryDashboard code="PLS" />; break
    case 'leads': page = <Leads />; break
    case 'accounts': page = <Accounts />; break
    case 'account': page = <Account360 id={route.id!} />; break
    case 'contacts': page = <Contacts />; break
    case 'opportunities': page = <Opportunities />; break
    case 'products': page = <Products />; break
    case 'samples': page = <Samples />; break
    case 'quotations': page = <Quotations />; break
    case 'orders': page = <Orders />; break
    case 'activities': page = <Activities />; break
    case 'calendar': page = <Activities initialView="calendar" />; break
    case 'campaigns': page = <Campaigns />; break
    case 'competitors': page = <Competitors />; break
    case 'reports': page = can('reports.view') ? <Reports /> : <NoAccess />; break
    case 'copilot': page = can('copilot.use') ? <Copilot /> : <NoAccess />; break
    case 'admin': page = ['admin.users', 'admin.masters', 'admin.settings', 'audit.view'].some(can) ? <Admin /> : <NoAccess />; break
    default: page = <Dashboard />
  }
  const activeKey = route.page === 'account' ? 'accounts' : route.page === 'calendar' ? 'activities' : route.page

  const nav = (
    <nav className="flex flex-col h-full">
      <div className="px-4 pt-4 pb-3 flex items-center justify-between"><Logo size={34} /><button className="lg:hidden btn btn-ghost btn-sm !text-white" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button></div>
      <div className="flex-1 overflow-y-auto scroll-thin px-3 pb-4">
        {NAV.map((g, gi) => {
          const items = g.items.filter(allowed)
          if (!items.length) return null
          return (
            <div key={gi} className="mt-3">
              {g.group && <div className="px-3 pb-1.5 text-[11px] font-bold text-white/40">{g.group}</div>}
              <div className="space-y-0.5">{items.map((i) => (
                <a key={i.key} href={`#${i.key}`} onClick={(e) => { e.preventDefault(); go(i.key); setMobileNav(false) }} className={clsx('nav-item', activeKey === i.key && 'active')}>
                  <span className="opacity-90">{i.icon}</span>{i.label}
                </a>))}</div>
            </div>
          )
        })}
      </div>
      <div className="m-3 rounded-xl bg-white/[.06] p-3 flex items-center gap-2.5">
        <Avatar name={user.full_name} color={user.avatar_color} size={32} />
        <div className="min-w-0 flex-1"><div className="text-[13px] font-bold text-white truncate">{user.full_name}</div><div className="text-[11.5px] text-white/55 truncate">{user.role_name}</div></div>
        <button className="btn btn-ghost btn-sm !px-2 !text-white/70 hover:!text-white" onClick={app.logout} title="Sign out" aria-label="Sign out"><LogOut size={16} /></button>
      </div>
    </nav>
  )

  return (
    <div className="h-full flex">
      <aside className="hidden lg:block w-[248px] shrink-0 bg-[color:var(--color-brand-950)]">{nav}</aside>
      {mobileNav && <div className="lg:hidden fixed inset-0 z-50"><div className="absolute inset-0 bg-black/40" onClick={() => setMobileNav(false)} /><aside className="relative w-[268px] h-full bg-[color:var(--color-brand-950)] slidein">{nav}</aside></div>}
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar onMenu={() => setMobileNav(true)} sales={sales} />
        <main id="main-scroll" className="flex-1 overflow-y-auto scroll-thin">
          <div className="mx-auto max-w-[1480px] px-4 sm:px-6 lg:px-8 py-6">{page}</div>
        </main>
      </div>
      {drawer}
      <div className="fixed bottom-4 right-4 z-[80] space-y-2 w-[min(380px,calc(100vw-32px))]" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={clsx('rise rounded-xl px-4 py-3 text-[13px] font-semibold shadow-xl flex gap-2.5 items-start',
            t.kind === 'error' ? 'bg-[#7a1c14] text-white' : t.kind === 'info' ? 'bg-[color:var(--color-brand-900)] text-white' : 'bg-[#064e3b] text-white')}>
            <span className="mt-0.5 h-2 w-2 rounded-full shrink-0" style={{ background: t.kind === 'error' ? '#fca5a5' : '#7ab8ff' }} />{t.text}
          </div>
        ))}
      </div>
    </div>
  )
}

function NoAccess() {
  return <div className="card p-10 text-center"><div className="font-extrabold text-[18px] ink">You don't have access to this area</div><p className="muted mt-1">Your role does not include this permission. Ask your CRM administrator if you need it.</p></div>
}

function TopBar({ onMenu, sales }: { onMenu: () => void; sales: boolean }) {
  const { companies, categories, filters, setFilters, go, theme, setTheme, openDrawer, can, user } = useApp()
  const [searchOpen, setSearchOpen] = useState(false)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true) } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])
  const cats = filters.companyId === 'all' ? categories : categories.filter((c) => c.company_id === filters.companyId)
  return (
    <header className="sticky top-0 z-30 surface border-b bd">
      <div className="h-[60px] flex items-center gap-2 px-3 sm:px-5">
        <button className="lg:hidden btn btn-ghost !px-2" onClick={onMenu} aria-label="Open menu"><Menu size={19} /></button>
        <select className="input !h-9 !w-auto max-w-[170px] hidden md:block font-semibold" value={filters.companyId} aria-label="Company"
          onChange={(e) => setFilters({ companyId: e.target.value, categoryId: 'all' })}>
          <option value="all">All group companies</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.short_name}</option>)}
        </select>
        <select className="input !h-9 !w-auto max-w-[200px] hidden sm:block font-semibold" value={filters.categoryId} aria-label="Product category" onChange={(e) => setFilters({ categoryId: e.target.value })}>
          <option value="all">All product categories</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="flex-1 max-w-md flex items-center gap-2 h-9 px-3 rounded-[9px] border bd surface-2 muted text-[13px] hover:border-[color:var(--color-brand-400)] transition-colors" onClick={() => setSearchOpen(true)}>
          <Search size={15} /><span className="truncate">Search customers, leads, deals…</span><span className="ml-auto kbd hidden md:inline">Ctrl K</span>
        </button>
        <div className="ml-auto flex items-center gap-1">
          <span className="hidden xl:inline-flex mr-1"><SampleBadge /></span>
          {sales && <QuickCreate />}
          <button className="btn btn-ghost !px-2" onClick={() => go('calendar')} title="Calendar" aria-label="Calendar"><CalendarDays size={18} /></button>
          <Notifications />
          <button className="btn btn-ghost !px-2" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Switch theme" aria-label="Switch theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          <ProfileMenu />
        </div>
      </div>
      {searchOpen && <GlobalSearch onClose={() => setSearchOpen(false)} />}
    </header>
  )
}

function useOutside(onOut: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut() }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [onOut])
  return ref
}

function QuickCreate() {
  const { openDrawer, can } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useOutside(() => setOpen(false))
  const close = () => openDrawer(null)
  const items = [
    { label: 'Lead', perm: 'leads.create', node: <LeadForm onClose={close} /> },
    { label: 'Customer', perm: 'customers.create', node: <CustomerForm onClose={close} /> },
    { label: 'Opportunity', perm: 'opportunities.manage', node: <OpportunityForm onClose={close} /> },
    { label: 'Activity / follow-up', perm: 'opportunities.manage', node: <ActivityForm onClose={close} /> },
    { label: 'Sample request', perm: 'opportunities.manage', node: <SampleForm onClose={close} /> },
    { label: 'Quotation', perm: 'quotations.manage', node: <QuotationEditor onClose={close} /> },
    { label: 'Sales order', perm: 'orders.manage', node: <OrderForm onClose={close} /> },
  ].filter((i) => can(i.perm))
  if (!items.length) return null
  return (
    <div className="relative" ref={ref}>
      <button className="btn btn-primary !h-9" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}><Plus size={16} /><span className="hidden sm:inline">Create</span></button>
      {open && (
        <div className="absolute right-0 mt-2 w-56 card !rounded-xl p-1.5 fade z-40" role="menu">
          {items.map((i) => <button key={i.label} role="menuitem" className="w-full text-left px-3 py-2 rounded-lg text-[13px] font-semibold ink hover:bg-[color:var(--color-brand-50)] dark:hover:bg-white/5" onClick={() => { setOpen(false); openDrawer(i.node) }}>{i.label}</button>)}
        </div>
      )}
    </div>
  )
}

function Notifications() {
  const { go, version, bump, user } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useOutside(() => setOpen(false))
  const { data } = useQuery(async () => {
    const list = await q(`select id, kind, title, body, entity, entity_id, read_at, created_at from crm.notifications order by created_at desc limit 25`)
    const [live] = await q(`select count(*) filter (where due_at < now() and completed_at is null)::int overdue,
                                   count(*) filter (where due_at::date = current_date and completed_at is null)::int today
                              from crm.activities where owner_id = $1`, [user.id])
    return { list, live }
  }, [version])
  const unread = (data?.list || []).filter((n: any) => !n.read_at).length
  const markAll = async () => { await q(`update crm.notifications set read_at = now() where read_at is null`); bump() }
  const target = (e: string) => ({ lead: 'leads', opportunity: 'opportunities', quotation: 'quotations', activity: 'activities', target: 'dashboard', sample: 'samples', customer: 'accounts', order: 'orders' } as any)[e] || 'dashboard'
  return (
    <div className="relative" ref={ref}>
      <button className="btn btn-ghost !px-2 relative" onClick={() => setOpen(!open)} aria-label={`Notifications, ${unread} unread`}>
        <Bell size={18} />{(unread > 0 || (data?.live.overdue ?? 0) > 0) && <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-[#dc2626] text-white text-[10px] font-bold grid place-items-center">{unread + (data?.live.overdue ? 1 : 0)}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[min(380px,calc(100vw-24px))] card !rounded-xl fade z-40 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b bd"><span className="font-bold ink">Notifications</span>{unread > 0 && <button className="text-[12px] font-semibold text-[color:var(--color-brand-600)]" onClick={markAll}>Mark all read</button>}</div>
          {data && (data.live.overdue > 0 || data.live.today > 0) && (
            <button className="w-full text-left px-4 py-3 bg-amber-50 dark:bg-amber-500/10 border-b bd" onClick={() => { setOpen(false); go('activities') }}>
              <div className="text-[13px] font-bold text-amber-900 dark:text-amber-200">{data.live.overdue} overdue and {data.live.today} due today</div>
              <div className="text-[12px] text-amber-800/80 dark:text-amber-200/70">Open your follow-up planner</div>
            </button>
          )}
          <div className="max-h-[380px] overflow-y-auto scroll-thin">
            {(data?.list || []).length === 0 && <div className="p-6 text-center muted text-[13px]">You're all caught up.</div>}
            {(data?.list || []).map((n: any) => (
              <button key={n.id} className={clsx('w-full text-left px-4 py-3 border-b bd hover:bg-[color:var(--color-brand-50)] dark:hover:bg-white/5 flex gap-3', !n.read_at && 'bg-[color:var(--color-brand-50)]/50 dark:bg-white/[.03]')}
                onClick={async () => { await q(`update crm.notifications set read_at = now() where id = $1`, [n.id]); bump(); setOpen(false); go(target(n.entity)) }}>
                <span className={clsx('mt-1.5 h-2 w-2 rounded-full shrink-0', n.read_at ? 'bg-transparent' : 'bg-[color:var(--color-brand-500)]')} />
                <span className="min-w-0"><span className="block text-[13px] font-semibold ink">{n.title}</span>{n.body && <span className="block text-[12px] muted truncate">{n.body}</span>}<span className="block text-[11.5px] faint mt-0.5">{ago(n.created_at)}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function ProfileMenu() {
  const { user, logout, openDrawer } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useOutside(() => setOpen(false))
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-1.5 pl-1 pr-1.5 h-9 rounded-full hover:bg-[color:var(--border)]/50" onClick={() => setOpen(!open)} aria-label="Profile">
        <Avatar name={user.full_name} color={user.avatar_color} size={30} /><ChevronDown size={14} className="muted hidden sm:block" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 card !rounded-xl p-1.5 fade z-40">
          <div className="px-3 py-2.5 border-b bd mb-1"><div className="font-bold ink">{user.full_name}</div><div className="text-[12px] muted">{user.email}</div><div className="mt-1.5"><Badge tone="teal">{user.role_name}</Badge></div></div>
          <button className="w-full text-left px-3 py-2 rounded-lg text-[13px] font-semibold ink hover:bg-[color:var(--color-brand-50)] dark:hover:bg-white/5" onClick={() => { setOpen(false); openDrawer(<PasswordForm />) }}>Change password</button>
          <button className="w-full text-left px-3 py-2 rounded-lg text-[13px] font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2" onClick={logout}><LogOut size={14} />Sign out</button>
        </div>
      )}
    </div>
  )
}

function PasswordForm() {
  const { user, openDrawer, toast } = useApp()
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [err, setErr] = useState<string | null>(null)
  const save = async () => {
    if (a.length < 8) return setErr('Use at least 8 characters.')
    if (a !== b) return setErr('The two passwords do not match.')
    try { await q(`select crm.set_password($1, $2)`, [user.id, a]); toast('Password changed'); openDrawer(null) } catch (e: any) { setErr(e.message) }
  }
  return (
    <Drawer title="Change password" onClose={() => openDrawer(null)} width={440} footer={<><button className="btn btn-outline" onClick={() => openDrawer(null)}>Cancel</button><button className="btn btn-primary" onClick={save}>Save password</button></>}>
      <div className="space-y-4">
        <Field label="New password" required><input className="input" type="password" value={a} onChange={(e) => setA(e.target.value)} /></Field>
        <Field label="Repeat new password" required error={err}><input className="input" type="password" value={b} onChange={(e) => setB(e.target.value)} /></Field>
      </div>
    </Drawer>
  )
}

function GlobalSearch({ onClose }: { onClose: () => void }) {
  const { go, openDrawer } = useApp()
  const [t, setT] = useState('')
  const [res, setRes] = useState<any[]>([])
  const [sel, setSel] = useState(0)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => {
    if (t.trim().length < 2) { setRes([]); return }
    const h = setTimeout(async () => {
      const like = `%${t.trim()}%`
      const rows = await q(`
        (select 'Account' kind, id, code, legal_name as name, country as sub from crm.customers where legal_name ilike $1 or code ilike $1 or trading_name ilike $1 limit 6)
        union all (select 'Lead', id, code, company_name, status || ' · ' || contact_person from crm.leads where company_name ilike $1 or code ilike $1 or contact_person ilike $1 or email ilike $1 limit 6)
        union all (select 'Opportunity', id, code, title, (select legal_name from crm.customers c where c.id = customer_id) from crm.opportunities where title ilike $1 or code ilike $1 limit 6)
        union all (select 'Quotation', id, number || ' v' || version, number, status from crm.quotations where number ilike $1 and is_latest limit 4)
        union all (select 'Contact', customer_id, null, full_name, coalesce(designation, '') || ' · ' || coalesce(email, '') from crm.customer_contacts where full_name ilike $1 or email ilike $1 limit 4)
        union all (select 'Product', id, model_code, name, null from crm.products where name ilike $1 or model_code ilike $1 limit 4)`, [like])
      setRes(rows); setSel(0)
    }, 140)
    return () => clearTimeout(h)
  }, [t])
  const open = async (r: any) => {
    onClose()
    const m = await import('./components/forms')
    const qm = await import('./components/quotation')
    if (r.kind === 'Account' || r.kind === 'Contact') go({ page: 'account', id: r.id })
    else if (r.kind === 'Lead') { go('leads'); openDrawer(<m.LeadDrawer id={r.id} />) }
    else if (r.kind === 'Opportunity') { go('opportunities'); openDrawer(<m.OpportunityDrawer id={r.id} />) }
    else if (r.kind === 'Quotation') { go('quotations'); openDrawer(<qm.QuotationEditor id={r.id} onClose={() => openDrawer(null)} />) }
    else if (r.kind === 'Product') go({ page: 'products', id: r.id })
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Global search">
      <div className="absolute inset-0 bg-[#0a1633]/40 backdrop-blur-[2px] fade" onClick={onClose} />
      <div className="relative w-full max-w-xl card !rounded-2xl rise overflow-hidden">
        <div className="flex items-center gap-3 px-4 border-b bd"><Search size={18} className="muted" />
          <input autoFocus className="flex-1 h-14 bg-transparent outline-none text-[16px] ink" placeholder="Search accounts, leads, opportunities, quotations, products…" value={t} onChange={(e) => setT(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(res.length - 1, s + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) } if (e.key === 'Enter' && res[sel]) open(res[sel]) }} />
          <span className="kbd">Esc</span></div>
        <div className="max-h-[55vh] overflow-y-auto scroll-thin p-1.5">
          {t.trim().length < 2 ? <div className="p-6 text-center muted text-[13px]">Type at least two characters. Results respect your access rights.</div>
            : !res.length ? <div className="p-6 text-center muted text-[13px]">No matches for “{t}”.</div>
              : res.map((r, i) => (
                <button key={r.kind + r.id + i} onMouseEnter={() => setSel(i)} onClick={() => open(r)} className={clsx('w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left', i === sel && 'bg-[color:var(--color-brand-50)] dark:bg-white/5')}>
                  <Badge tone={{ Account: 'teal', Lead: 'sky', Opportunity: 'violet', Quotation: 'amber', Contact: 'indigo', Product: 'slate' }[r.kind as string]}>{r.kind}</Badge>
                  <span className="min-w-0 flex-1"><span className="block font-semibold ink truncate">{r.name}</span><span className="block text-[12px] muted truncate">{[r.code, r.sub].filter(Boolean).join(' · ')}</span></span>
                </button>))}
        </div>
      </div>
    </div>
  )
}
