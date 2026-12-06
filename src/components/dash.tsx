import { useMemo, type ReactNode } from 'react'
import { CalendarRange } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import { PERIODS, type PeriodKey } from '../lib/period'
import { date, inr, money } from '../lib/format'
import { Badge, CatChip, DataTable, Drawer, UserCell, type Column } from './ui'
import type { F } from '../lib/analytics'

// Same filter object for every dashboard (rule 9)
export function useF(opts: { user?: string | null; cats?: string[] | null } = {}): F {
  const { range, scopeCategories, filters, user, can } = useApp()
  const execFilter = opts.user !== undefined ? opts.user : user.role_code === 'sales_exec' ? user.id : filters.execId === 'all' ? null : filters.execId
  const cats = opts.cats !== undefined ? opts.cats : scopeCategories
  return useMemo(() => ({ from: range.from, to: range.to, cats, user: execFilter }), [range.from, range.to, JSON.stringify(cats), execFilter])
}

export function FilterBar({ showExec = true, showCategory = true, extra, dark }: { showExec?: boolean; showCategory?: boolean; extra?: ReactNode; dark?: boolean }) {
  const { filters, setFilters, range, execs, can, categories, companies } = useApp()
  const canSeeOthers = can('records.view_all') || can('records.view_team')
  const cls = dark ? '!bg-white/10 !border-white/15 !text-white [&>option]:text-black' : ''
  return (
    <div className={`flex flex-wrap items-center gap-2 ${dark ? '' : 'card px-3 py-2.5 mb-5'}`}>
      <CalendarRange size={16} className={dark ? 'text-white/60' : 'muted'} />
      <select className={`input !h-9 !w-auto font-semibold ${cls}`} value={filters.period} onChange={(e) => setFilters({ period: e.target.value as PeriodKey })} aria-label="Period">
        {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>
      {filters.period === 'custom' && <>
        <input type="date" className={`input !h-9 !w-auto ${cls}`} value={filters.custom.from || range.from} onChange={(e) => setFilters({ custom: { ...filters.custom, from: e.target.value, to: filters.custom.to || range.to } })} aria-label="From" />
        <span className={dark ? 'text-white/60' : 'muted'}>to</span>
        <input type="date" className={`input !h-9 !w-auto ${cls}`} value={filters.custom.to || range.to} onChange={(e) => setFilters({ custom: { ...filters.custom, to: e.target.value, from: filters.custom.from || range.from } })} aria-label="To" />
      </>}
      {showCategory && <select className={`input !h-9 !w-auto font-semibold ${cls}`} value={filters.categoryId} onChange={(e) => setFilters({ categoryId: e.target.value })} aria-label="Product category">
        <option value="all">{filters.companyId === 'all' ? 'All categories (combined)' : `All ${companies.find((c) => c.id === filters.companyId)?.short_name} categories`}</option>
        {categories.filter((c) => filters.companyId === 'all' || c.company_id === filters.companyId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>}
      {showExec && canSeeOthers && (
        <select className={`input !h-9 !w-auto font-semibold ${cls}`} value={filters.execId} onChange={(e) => setFilters({ execId: e.target.value })} aria-label="Sales executive">
          <option value="all">All sales executives</option>{execs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
        </select>
      )}
      <span className={`text-[12.5px] ml-auto ${dark ? 'text-white/60' : 'muted'}`}>{range.label} · {date(range.from)} – {date(range.to)}</span>
      {extra}
    </div>
  )
}

// Generic drill-down: shows the underlying records behind any KPI or chart element
export type DrillKind = 'orders' | 'opps' | 'leads' | 'quotes' | 'activities' | 'customers'
export function Drill({ title, kind, where, params, subtitle }: { title: string; kind: DrillKind; where: string; params: unknown[]; subtitle?: string }) {
  const { openDrawer, go } = useApp()
  const SQL: Record<DrillKind, string> = {
    orders: `select v.order_id as id, v.order_code as code, c.legal_name as customer, v.order_date, v.category_id, v.user_id, v.share_pct, v.revenue_inr, v.status, v.is_export, v.customer_id
             from crm.v_revenue v join crm.customers c on c.id = v.customer_id where ${where} order by v.revenue_inr desc limit 500`,
    opps: `select v.opportunity_id as id, v.code, v.title, c.legal_name as customer, v.stage, v.category_id, v.user_id, v.share_pct, v.value_inr, v.weighted_inr, v.expected_close, v.customer_id
           from crm.v_pipeline v join crm.customers c on c.id = v.customer_id where ${where} order by v.value_inr desc limit 500`,
    leads: `select l.id, l.code, l.company_name, l.status, l.category_id, l.owner_id, l.created_at, s.name as source, l.score from crm.leads l join crm.lead_sources s on s.id = l.source_id where ${where} order by l.created_at desc limit 500`,
    quotes: `select qt.id, qt.number, qt.version, qt.status, c.legal_name as customer, qt.total, qt.currency, qt.quote_date, qt.owner_id, qt.category_id from crm.quotations qt join crm.customers c on c.id = qt.customer_id where ${where} order by qt.quote_date desc limit 500`,
    activities: `select a.id, a.activity_type, a.subject, a.due_at, a.completed_at, a.owner_id from crm.activities a where ${where} order by a.due_at limit 500`,
    customers: `select c.id, c.code, c.legal_name, c.country, c.customer_type, c.status, c.owner_id from crm.customers c where ${where} order by c.legal_name limit 500`,
  }
  const d = useQuery(() => q(SQL[kind], params), [kind, where, JSON.stringify(params)])
  const cols: Record<DrillKind, Column<any>[]> = {
    orders: [{ key: 'code', label: 'Order', render: (r) => <div><b className="ink">{r.code}</b><div className="text-[12px] muted">{r.customer}</div></div>, value: (r) => `${r.code} ${r.customer}` }, { key: 'order_date', label: 'Date', render: (r) => date(r.order_date) },
      { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} /> }, { key: 'user_id', label: 'Credited to', render: (r) => <span className="inline-flex gap-1.5 items-center"><UserCell id={r.user_id} />{Number(r.share_pct) < 100 && <Badge tone="violet">{r.share_pct}%</Badge>}</span> },
      { key: 'revenue_inr', label: 'Revenue (credited)', money: true, render: (r) => inr(r.revenue_inr) }, { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> }],
    opps: [{ key: 'title', label: 'Opportunity', render: (r) => <div><b className="ink">{r.title}</b><div className="text-[12px] muted">{r.code} · {r.customer}</div></div>, value: (r) => `${r.title} ${r.customer}` }, { key: 'stage', label: 'Stage', render: (r) => <Badge>{r.stage}</Badge> },
      { key: 'user_id', label: 'Credited to', render: (r) => <span className="inline-flex gap-1.5 items-center"><UserCell id={r.user_id} />{Number(r.share_pct) < 100 && <Badge tone="violet">{r.share_pct}%</Badge>}</span> }, { key: 'value_inr', label: 'Value', money: true, render: (r) => inr(r.value_inr) },
      { key: 'weighted_inr', label: 'Weighted', money: true, render: (r) => inr(r.weighted_inr) }, { key: 'expected_close', label: 'Close', render: (r) => date(r.expected_close) }],
    leads: [{ key: 'company_name', label: 'Lead', render: (r) => <div><b className="ink">{r.company_name}</b><div className="text-[12px] muted">{r.code}</div></div> }, { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> },
      { key: 'source', label: 'Source' }, { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} /> }, { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} /> }, { key: 'created_at', label: 'Created', render: (r) => date(r.created_at) }],
    quotes: [{ key: 'number', label: 'Quotation', render: (r) => <div><b className="ink">{r.number} v{r.version}</b><div className="text-[12px] muted">{r.customer}</div></div> }, { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> },
      { key: 'total', label: 'Total', money: true, render: (r) => money(r.total, r.currency, true) }, { key: 'quote_date', label: 'Date', render: (r) => date(r.quote_date) }, { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} /> }],
    activities: [{ key: 'subject', label: 'Activity', render: (r) => <div><b className="ink">{r.subject}</b><div className="text-[12px] muted">{r.activity_type}</div></div> }, { key: 'due_at', label: 'Due', render: (r) => date(r.due_at) },
      { key: 'completed_at', label: 'Done', render: (r) => (r.completed_at ? date(r.completed_at) : <Badge tone="red">Pending</Badge>) }, { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} /> }],
    customers: [{ key: 'legal_name', label: 'Customer', render: (r) => <div><b className="ink">{r.legal_name}</b><div className="text-[12px] muted">{r.code} · {r.customer_type}</div></div> }, { key: 'country', label: 'Country' }, { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> }, { key: 'owner_id', label: 'Owner', render: (r) => <UserCell id={r.owner_id} /> }],
  }
  const open = async (r: any) => {
    const f = await import('./forms'), qm = await import('./quotation'), om = await import('./order')
    if (kind === 'orders') openDrawer(<om.OrderDrawer id={r.id} />)
    else if (kind === 'opps') openDrawer(<f.OpportunityDrawer id={r.id} />)
    else if (kind === 'leads') openDrawer(<f.LeadDrawer id={r.id} />)
    else if (kind === 'quotes') openDrawer(<qm.QuotationEditor id={r.id} onClose={() => openDrawer(null)} />)
    else if (kind === 'activities') openDrawer(<f.ActivityForm id={r.id} onClose={() => openDrawer(null)} />)
    else if (kind === 'customers') go({ page: 'account', id: r.id })
  }
  const total = kind === 'orders' ? (d.data || []).reduce((s: number, r: any) => s + Number(r.revenue_inr), 0) : kind === 'opps' ? (d.data || []).reduce((s: number, r: any) => s + Number(r.value_inr), 0) : null
  return (
    <Drawer title={title} subtitle={subtitle || (total != null ? `${(d.data || []).length} records · ${inr(total)}` : `${(d.data || []).length} records`)} onClose={() => openDrawer(null)} width={980}>
      <DataTable columns={cols[kind]} rows={d.data} loading={d.loading} error={d.error} onRow={open} exportName={title} pageSize={20} rowKey={kind === 'orders' || kind === 'opps' ? '_k' : 'id'} />
    </Drawer>
  )
}

// SQL fragment helpers for drill-downs that mirror the analytics filters exactly
export function drillWhere(f: F, alias = 'v', catCol = 'category_id', userCol = 'user_id', start = 1) {
  const p: unknown[] = []; const parts: string[] = []
  if (f.cats) { p.push(f.cats); parts.push(`${alias}.${catCol} = any($${start + p.length - 1}::uuid[])`) }
  if (f.user) { p.push(f.user); parts.push(`${alias}.${userCol} = $${start + p.length - 1}::uuid`) }
  return { sql: parts.length ? parts.join(' and ') : 'true', params: p }
}

export function SectionTitle({ children, sub, dark }: { children: ReactNode; sub?: ReactNode; dark?: boolean }) {
  return <div className="mt-8 mb-3 flex items-end justify-between gap-3"><div><h2 className={`text-[18px] font-extrabold tracking-[-0.01em] ${dark ? 'text-white' : 'ink'}`}>{children}</h2>{sub && <p className={`text-[13px] ${dark ? 'text-white/60' : 'muted'}`}>{sub}</p>}</div></div>
}

// Ranking weights come from Administration → Settings (configurable KPIs, not lead volume)
export function useWeights(): Record<string, number> {
  const r = useQuery(() => import('../lib/analytics').then((m) => m.weights()), [])
  return r.data || { achievement: 40, revenue: 20, conversion: 15, pipeline: 10, followup: 10, new_customers: 5 }
}
export const WEIGHT_LABELS: Record<string, string> = { achievement: 'pro-rata target achievement', revenue: 'revenue', conversion: 'win rate', pipeline: 'weighted pipeline', followup: 'follow-up compliance', new_customers: 'new customers' }
export const weightText = (w: Record<string, number>) => Object.entries(w).filter(([, v]) => v > 0).map(([k, v]) => `${WEIGHT_LABELS[k] || k} ${v}`).join(', ')
