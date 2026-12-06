import { useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Columns3, List, Plus, Timer } from 'lucide-react'
import { q } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { date, inr, money } from '../lib/format'
import { Badge, CatChip, DataTable, Kpi, PageHeader, Segmented, UserCell, type Column } from '../components/ui'
import { OpportunityDrawer, OpportunityForm, ReasonModal, stagesFor, useLookups } from '../components/forms'

export default function Opportunities() {
  const { scopeCategories, categories, openDrawer, can, user, execs, allUsers, filters, setFilters } = useApp()
  const lk = useLookups()
  const [view, setView] = useState<'board' | 'table'>('board')
  const [state, setState] = useState('open')
  const [owner, setOwner] = useState('all')
  const boardCat = filters.categoryId !== 'all' ? filters.categoryId : (scopeCategories?.[0] || categories[0]?.id)
  const d = useQuery(() => q(`
    select o.id, o.code, o.title, o.category_id, o.customer_id, c.legal_name as customer, c.country, o.value, o.currency, round(o.value * crm.fx(o.currency, current_date)) as value_inr,
      o.probability, round(o.value * crm.fx(o.currency, current_date) * o.probability / 100) as weighted_inr, o.expected_close, o.owner_id, o.stage_id, s.name as stage, s.seq, s.is_won, s.is_lost, s.stall_days,
      extract(day from now() - o.stage_changed_at)::int as in_stage, extract(day from now() - o.created_at)::int as age, o.next_action, o.next_action_date, o.loss_reason,
      (select count(*) from crm.opportunity_credits x where x.opportunity_id = o.id)::int as sellers
    from crm.opportunities o join crm.customers c on c.id = o.customer_id join crm.opportunity_stages s on s.id = o.stage_id
    where ($1::uuid[] is null or o.category_id = any($1)) order by o.expected_close`, [scopeCategories]), [scopeCategories])
  const rows = useMemo(() => (d.data || []).filter((r: any) =>
    (state === 'all' || (state === 'open' ? !r.is_won && !r.is_lost : state === 'won' ? r.is_won : state === 'lost' ? r.is_lost : state === 'stalled' ? !r.is_won && !r.is_lost && r.in_stage > r.stall_days : state === 'overdue' ? !r.is_won && !r.is_lost && new Date(r.expected_close) < new Date() : true)) &&
    (owner === 'all' || r.owner_id === owner)), [d.data, state, owner])
  const open = (d.data || []).filter((r: any) => !r.is_won && !r.is_lost)
  const sum = (a: any[], k: string) => a.reduce((s, r) => s + Number(r[k] || 0), 0)
  const now = new Date(); const mEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const cols: Column<any>[] = [
    { key: 'title', label: 'Opportunity', render: (r) => <div><div className="font-bold ink">{r.title}</div><div className="text-[12px] muted">{r.code} · {r.customer}</div></div>, value: (r) => `${r.title} ${r.customer} ${r.code}` },
    { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} />, hideBelow: 'md' },
    { key: 'stage', label: 'Stage', render: (r) => <span className="inline-flex gap-1.5 items-center"><Badge tone={r.is_won ? 'green' : r.is_lost ? 'red' : 'sky'}>{r.stage}</Badge>{!r.is_won && !r.is_lost && r.in_stage > r.stall_days && <Badge tone="amber">Stalled</Badge>}</span>, value: (r) => r.seq },
    { key: 'value_inr', label: 'Value', money: true, render: (r) => <span title={inr(r.value_inr)}>{money(r.value, r.currency, true)}</span> },
    { key: 'probability', label: 'Prob.', num: true, render: (r) => `${r.probability}%` },
    { key: 'weighted_inr', label: 'Weighted', money: true, render: (r) => inr(r.weighted_inr), hideBelow: 'lg' },
    { key: 'expected_close', label: 'Close', render: (r) => <span className={clsx(!r.is_won && !r.is_lost && new Date(r.expected_close) < new Date() && 'text-red-600 font-bold')}>{date(r.expected_close)}</span> },
    { key: 'owner_id', label: 'Executive', render: (r) => <span className="inline-flex items-center gap-1"><UserCell id={r.owner_id} />{r.sellers > 1 && <Badge tone="violet">+{r.sellers - 1}</Badge>}</span>, value: (r) => allUsers.find((u) => u.id === r.owner_id)?.full_name, hideBelow: 'md' },
  ]
  const toolbar = <>
    <select className="input !h-9 !w-auto" value={state} onChange={(e) => setState(e.target.value)} aria-label="State"><option value="open">Open</option><option value="stalled">Stalled</option><option value="overdue">Overdue closure</option><option value="won">Won</option><option value="lost">Lost</option><option value="all">All</option></select>
    {user.role_code !== 'sales_exec' && <select className="input !h-9 !w-auto" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Executive"><option value="all">All executives</option>{execs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>}
  </>
  return (
    <>
      <PageHeader title="Opportunities" subtitle="Weighted pipeline uses each stage's probability. Credit splits keep team totals free of double counting."
        actions={<>
          <Segmented value={view} onChange={setView} options={[{ key: 'board', label: <span className="inline-flex items-center gap-1.5"><Columns3 size={14} />Pipeline</span> }, { key: 'table', label: <span className="inline-flex items-center gap-1.5"><List size={14} />Table</span> }]} />
          {can('opportunities.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<OpportunityForm onClose={() => openDrawer(null)} />)}><Plus size={16} />New opportunity</button>}
        </>} />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        <Kpi label="Open opportunities" value={open.length} loading={!d.data} onClick={() => setState('open')} />
        <Kpi label="Pipeline value" value={inr(sum(open, 'value_inr'))} loading={!d.data} />
        <Kpi label="Weighted pipeline" value={inr(sum(open, 'weighted_inr'))} loading={!d.data} />
        <Kpi label="Closing this month" value={inr(sum(open.filter((r: any) => new Date(r.expected_close) <= mEnd && new Date(r.expected_close) >= new Date(now.getFullYear(), now.getMonth(), 1)), 'value_inr'))} loading={!d.data} />
        <Kpi label="Stalled deals" value={open.filter((r: any) => r.in_stage > r.stall_days).length} tone="warn" onClick={() => setState('stalled')} loading={!d.data} />
        <Kpi label="Overdue closure" value={open.filter((r: any) => new Date(r.expected_close) < now).length} tone="bad" onClick={() => setState('overdue')} loading={!d.data} />
      </div>
      {view === 'table' ? <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} toolbar={toolbar} exportName="Opportunities" onRow={(r) => openDrawer(<OpportunityDrawer id={r.id} />)} />
        : <>
          <div className="card px-4 py-3 mb-3 flex flex-wrap items-center gap-2">
            <Segmented size="sm" value={boardCat} onChange={(v) => setFilters({ categoryId: v })} options={categories.map((c) => ({ key: c.id, label: c.name.replace('Industrial Safety ', '').replace(' & Components', '') }))} />
            {user.role_code !== 'sales_exec' && <select className="input !h-8 !w-auto" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Executive"><option value="all">All executives</option>{execs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>}
            <span className="text-[12px] muted ml-auto">Each category runs its own configured pipeline. Drag cards between stages.</span>
          </div>
          {lk.data && <Board stages={stagesFor(lk.data.stages, boardCat)} rows={(d.data || []).filter((r: any) => r.category_id === boardCat && (owner === 'all' || r.owner_id === owner))} />}
        </>}
    </>
  )
}

function Board({ stages, rows }: { stages: any[]; rows: any[] }) {
  const { openDrawer } = useApp()
  const { run } = useAction()
  const drag = useRef<any>(null)
  const [over, setOver] = useState<string | null>(null)
  const [lost, setLost] = useState<{ opp: any; stage: any } | null>(null)
  const recentClosed = (r: any) => (Date.now() - Date.parse(r.expected_close)) / 864e5 < 60
  const move = async (r: any, s: any) => {
    if (r.stage_id === s.id) return
    if (s.is_lost) { setLost({ opp: r, stage: s }); return }
    await run(() => q(`update crm.opportunities set stage_id = $2 where id = $1`, [r.id, s.id]), `${r.code} moved to ${s.name}`)
  }
  return (
    <div className="flex gap-3 overflow-x-auto scroll-thin pb-3">
      {stages.map((s) => {
        const items = rows.filter((r) => r.stage_id === s.id && (!(s.is_won || s.is_lost) || recentClosed(r)))
        const total = items.reduce((a, r) => a + Number(r.value_inr), 0)
        return (
          <div key={s.id} className={clsx('w-[262px] shrink-0 rounded-2xl p-2 transition-colors', over === s.id ? 'bg-[color:var(--color-brand-100)] dark:bg-white/10' : s.is_won ? 'bg-emerald-500/[.07]' : s.is_lost ? 'bg-red-500/[.06]' : 'bg-[color:var(--border)]/40')}
            onDragOver={(e) => { e.preventDefault(); setOver(s.id) }} onDragLeave={() => setOver(null)} onDrop={() => { setOver(null); drag.current && move(drag.current, s) }}>
            <div className="px-2 py-1.5">
              <div className="flex items-center justify-between"><span className="font-bold ink text-[13px] truncate">{s.name}</span><span className="text-[11.5px] muted font-bold">{s.probability}%</span></div>
              <div className="text-[12px] muted">{items.length} · {inr(total)}{(s.is_won || s.is_lost) && ' · last 60 days'}</div>
            </div>
            <div className="space-y-2 max-h-[62vh] overflow-y-auto scroll-thin pr-0.5">
              {items.map((r) => {
                const stalled = !s.is_won && !s.is_lost && r.in_stage > r.stall_days
                const overdue = !s.is_won && !s.is_lost && new Date(r.expected_close) < new Date()
                return (
                  <div key={r.id} draggable onDragStart={() => (drag.current = r)} onClick={() => openDrawer(<OpportunityDrawer id={r.id} />)}
                    className={clsx('card !rounded-xl p-3 cursor-grab active:cursor-grabbing hover:border-[color:var(--color-brand-400)] transition-colors', stalled && '!border-amber-300 dark:!border-amber-500/40')}>
                    <div className="font-bold ink text-[13px] leading-snug">{r.title}</div>
                    <div className="text-[12px] muted truncate">{r.customer}</div>
                    <div className="mt-2 flex items-center justify-between"><span className="text-[13px] font-extrabold ink">{money(r.value, r.currency, true)}</span><span className={clsx('text-[11.5px] font-semibold', overdue ? 'text-red-600' : 'muted')}>{date(r.expected_close).slice(0, 6)}</span></div>
                    <div className="mt-2 flex items-center justify-between"><UserCell id={r.owner_id} />{stalled && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600"><Timer size={12} />{r.in_stage} d</span>}</div>
                  </div>)
              })}
              {!items.length && <div className="text-center text-[12px] faint py-6">No deals</div>}
            </div>
          </div>)
      })}
      {lost && <ReasonModal title={`Mark ${lost.opp.code} as lost`} label="Loss reason" options={['Price — competitor cheaper', 'Lead time too long', 'Sample rejected — fit/feel', 'Project cancelled by customer', 'Lost to incumbent supplier', 'Certification not accepted']}
        onClose={() => setLost(null)} onSave={(r) => run(() => q(`update crm.opportunities set loss_reason = $2, stage_id = $3 where id = $1`, [lost.opp.id, r, lost.stage.id]), 'Marked as lost').then(() => setLost(null))} />}
    </div>
  )
}
