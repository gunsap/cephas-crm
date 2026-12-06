// Sales executive dashboard (rule 4): actions first, then overall and per-category
// target vs achievement for month / quarter / financial year, pipeline and weighted
// pipeline by category, and category contribution. Used for the executive's own
// view and, with a userId, by managers and the MD to open any executive.
import { useMemo } from 'react'
import clsx from 'clsx'
import { AlarmClock, ArrowLeft, CalendarCheck, CheckCircle2, Clock, FileText, Flame, Hourglass, Plus, Target, Users } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery, useAction } from '../lib/app'
import * as A from '../lib/analytics'
import { fyStart, fyLabel, quarterOf } from '../lib/period'
import { date, inr, localISO, monthLabel, num, pct, time } from '../lib/format'
import { ErrorBox, Avatar, Badge, Card, Kpi, Progress, SkeletonRows, shortCat } from '../components/ui'
import { Donut, Funnel, HBars, StackedBars, TrendChart } from '../components/charts'
import { Drill, FilterBar, SectionTitle, drillWhere, useF, useWeights, weightText } from '../components/dash'
import { Ring } from './MDDashboard'

function windows() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth()
  const qs = m - ((m + 9) % 12) % 3
  const fs = fyStart(now)
  return {
    month: { from: localISO(new Date(y, m, 1)), to: localISO(new Date(y, m + 1, 0)), label: now.toLocaleString('en-IN', { month: 'long' }) },
    quarter: { from: localISO(new Date(y, qs, 1)), to: localISO(new Date(y, qs + 3, 0)), label: `Q${quarterOf(now)}` },
    year: { from: localISO(fs), to: localISO(new Date(fs.getFullYear() + 1, 2, 31)), label: fyLabel(now) },
  }
}

export default function ExecDashboard({ userId, embedded }: { userId: string; embedded?: boolean }) {
  const { user, allUsers, categories, go, openDrawer, can, setFilters } = useApp()
  const { run } = useAction()
  const f = useF({ user: userId })
  const me = allUsers.find((u) => u.id === userId)
  const self = userId === user.id
  const W = useMemo(windows, [])
  const d = useQuery(async () => {
    const cats = f.cats
    const per = (w: { from: string; to: string }) => A.categoryTargets({ from: w.from, to: w.to, cats, user: userId })
    const [k, catPeriod, catM, catQ, catY, monthly, stages, fn, leadsM, wl, byCust, todo, quotes, closing, rankRows] = await Promise.all([
      A.kpis(f), A.categoryTargets(f), per(W.month), per(W.quarter), per(W.year), A.monthly(f, 12), A.pipelineByStage(f), A.funnel(f), A.leadsMonthly(f, 12), A.wonLost(f, 12), A.revenueBy(f, 'customer', 8),
      q(`select a.id, a.subject, a.activity_type, a.due_at, coalesce(c.legal_name, l.company_name, o.title) as about, a.customer_id, a.lead_id, a.opportunity_id
           from crm.activities a left join crm.customers c on c.id = a.customer_id left join crm.leads l on l.id = a.lead_id left join crm.opportunities o on o.id = a.opportunity_id
          where a.owner_id = $1 and a.completed_at is null and a.due_at < (current_date + 2)::timestamptz order by a.due_at limit 30`, [userId]),
      q(`select qt.id, qt.number, qt.version, qt.status, qt.total, qt.currency, qt.valid_until, c.legal_name from crm.quotations qt join crm.customers c on c.id = qt.customer_id
          where qt.owner_id = $1 and qt.is_latest and qt.status in ('Sent','Negotiation','Approval Pending','Draft') order by qt.valid_until nulls last limit 8`, [userId]),
      q(`select opportunity_id as id, code, title, stage, value_inr, weighted_inr, expected_close, category_id from crm.v_pipeline
          where user_id = $1 and is_open and expected_close <= current_date + 45 order by expected_close limit 10`, [userId]),
      A.execTable({ ...f, user: null }),
    ])
    return { k, catPeriod, catM, catQ, catY, monthly, stages, fn, leadsM, wl, byCust, todo, quotes, closing, rankRows }
  }, [userId, f.from, f.to, JSON.stringify(f.cats)])

  const x = d.data
  const w = useWeights()
  const ranked = useMemo(() => (x ? A.rank(x.rankRows, w) : []), [x, w])
  const mine = ranked.find((r) => r.id === userId)
  const dw = drillWhere(f, 'v', 'category_id', 'user_id', 3)
  const drillOrders = (title: string, extra = 'true') => openDrawer(<Drill title={title} kind="orders" where={`v.order_date between $1 and $2 and ${dw.sql} and ${extra}`} params={[f.from, f.to, ...dw.params]} />)
  const dwp = drillWhere(f, 'v', 'category_id', 'user_id', 1)
  const drillOpps = (title: string, extra = 'v.is_open') => openDrawer(<Drill title={title} kind="opps" where={`${extra} and ${dwp.sql}`} params={dwp.params} />)
  const complete = (id: string) => run(() => q(`update crm.activities set completed_at = now(), outcome = coalesce(outcome, 'Completed') where id = $1`, [id]), 'Follow-up marked done')
  const openAct = async (a: any) => {
    const m = await import('../components/forms')
    if (a.opportunity_id) openDrawer(<m.OpportunityDrawer id={a.opportunity_id} />)
    else if (a.lead_id) openDrawer(<m.LeadDrawer id={a.lead_id} />)
    else if (a.customer_id) go({ page: 'account', id: a.customer_id })
  }
  const ach = x && x.k.target ? (x.k.revenue / x.k.target) * 100 : 0
  const nowIso = new Date().toISOString()
  const overdue = x ? x.todo.filter((a: any) => a.due_at < nowIso && a.due_at.slice(0, 10) < localISO()) : []
  const today = x ? x.todo.filter((a: any) => !overdue.includes(a)) : []
  const totalRev = x ? x.catPeriod.reduce((s: number, c: any) => s + c.revenue, 0) : 0

  return (
    <div>
      {!embedded && !self && <button className="btn btn-ghost !px-2 mb-2" onClick={() => go('team')}><ArrowLeft size={16} />Team performance</button>}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <Avatar name={me?.full_name || ''} color={me?.avatar_color} size={50} />
          <div>
            <h1 className="text-[26px] leading-tight font-extrabold tracking-[-0.02em] ink">{self ? `Good ${greeting()}, ${user.full_name.split(' ')[0]}` : me?.full_name}</h1>
            <p className="muted text-[14px]">{self ? 'Your follow-ups, targets and pipeline across all product categories' : `${me?.title} · performance across all product categories`}{mine && <> · Team rank <b className="ink">#{mine.rank}</b> of {ranked.length}</>}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {self && <button className="btn btn-primary" onClick={async () => { const m = await import('../components/forms'); openDrawer(<m.ActivityForm onClose={() => openDrawer(null)} />) }}><Plus size={16} />Log activity</button>}
          {!self && can('records.view_all') && <select className="input !h-10 !w-auto font-semibold" value={userId} onChange={(e) => go({ page: 'team', id: e.target.value })} aria-label="Executive">
            {ranked.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}</select>}
        </div>
      </div>
      <FilterBar showExec={false} />

      {d.error ? <ErrorBox error={d.error} onRetry={d.reload} /> : !x ? <SkeletonRows n={8} h={70} /> : <>
        {/* ------------------------------------------------ actions first */}
        <div className="grid xl:grid-cols-[1.35fr_1fr] gap-4">
          <Card title={<span className="flex items-center gap-2"><AlarmClock size={16} className="text-[color:var(--color-brand-600)]" />Follow-ups due {overdue.length > 0 && <Badge tone="red">{overdue.length} overdue</Badge>}<Badge tone="amber">{today.length} today & tomorrow</Badge></span>}
            actions={<button className="btn btn-ghost !h-8 text-[13px]" onClick={() => go('activities')}>Planner</button>}>
            {!x.todo.length ? <div className="flex items-center gap-2 text-[13.5px] text-emerald-600 font-semibold py-4"><CheckCircle2 size={18} />All caught up. No follow-ups due.</div> : (
              <ul className="divide-y divide-[color:var(--border)] -mx-1 max-h-[330px] overflow-y-auto scroll-thin">
                {[...overdue, ...today].map((a: any) => { const late = overdue.includes(a); return (
                  <li key={a.id} className="flex items-center gap-3 px-1 py-2.5">
                    {self || can('records.reassign') ? <button className="h-5 w-5 rounded-full border-2 bd hover:border-emerald-500 shrink-0" title="Mark done" aria-label="Mark done" onClick={() => complete(a.id)} /> : <span className="h-2 w-2 rounded-full bg-current shrink-0 muted" />}
                    <button className="min-w-0 flex-1 text-left" onClick={() => openAct(a)}>
                      <div className="font-semibold ink text-[13.5px] truncate">{a.subject}</div>
                      <div className="text-[12px] muted truncate">{a.activity_type} · {a.about}</div>
                    </button>
                    <span className={clsx('text-[12px] font-bold whitespace-nowrap', late ? 'text-red-600' : 'text-amber-600')}>{late ? date(a.due_at) : `${a.due_at.slice(0, 10) === localISO() ? 'Today' : 'Tomorrow'} ${time(a.due_at)}`}</span>
                  </li>) })}
              </ul>)}
          </Card>
          <div className="grid gap-4">
            <Card title={<span className="flex items-center gap-2"><Hourglass size={16} className="text-[color:var(--color-brand-600)]" />Closing in the next 45 days</span>}>
              {!x.closing.length ? <div className="muted text-[13px]">No open opportunities due to close soon.</div> : x.closing.slice(0, 5).map((o: any) => (
                <button key={o.id} className="w-full flex items-center justify-between gap-3 py-2 border-b bd last:border-0 text-left" onClick={async () => { const m = await import('../components/forms'); openDrawer(<m.OpportunityDrawer id={o.id} />) }}>
                  <span className="min-w-0"><span className="block text-[13px] font-semibold ink truncate">{o.title}</span><span className="block text-[12px] muted">{o.stage} · {date(o.expected_close)}</span></span>
                  <span className={clsx('text-[13px] font-bold whitespace-nowrap', o.expected_close < localISO() ? 'text-red-600' : 'ink')}>{inr(o.value_inr)}</span></button>))}
            </Card>
            <Card title={<span className="flex items-center gap-2"><FileText size={16} className="text-[color:var(--color-brand-600)]" />Open quotations</span>}>
              {!x.quotes.length ? <div className="muted text-[13px]">No open quotations.</div> : x.quotes.slice(0, 4).map((r: any) => (
                <button key={r.id} className="w-full flex items-center justify-between gap-3 py-2 border-b bd last:border-0 text-left" onClick={async () => { const m = await import('../components/quotation'); openDrawer(<m.QuotationEditor id={r.id} onClose={() => openDrawer(null)} />) }}>
                  <span className="min-w-0"><span className="block text-[13px] font-semibold ink truncate">{r.number} v{r.version} · {r.legal_name}</span><span className="block text-[12px] muted">Valid until {date(r.valid_until)}</span></span><Badge>{r.status}</Badge></button>))}
            </Card>
          </div>
        </div>

        {/* ------------------------------------------------ overall target */}
        <SectionTitle sub="Revenue is your credited share of each order. Monthly targets are set by the MD; quarter and year are the sum of months.">Target vs achievement</SectionTitle>
        <div className="grid xl:grid-cols-[auto_1fr] gap-4">
          <div className="card rise p-5 flex items-center gap-5 bg-[color:var(--color-brand-950)] text-white !border-transparent">
            <Ring value={ach} pace={mine?.pace || 0} />
            <div className="space-y-2.5 min-w-[180px]">
              <div><div className="text-[12px] text-white/60 font-semibold">Achieved in period</div><div className="text-[28px] font-extrabold leading-tight">{inr(x.k.revenue)}</div></div>
              <div><div className="text-[12px] text-white/60 font-semibold">Target</div><div className="text-[18px] font-bold">{inr(x.k.target)}</div></div>
              <div className="text-[12px] text-white/60">Balance {inr(Math.max(0, x.k.target - x.k.revenue))}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Weighted pipeline" value={inr(x.k.weighted_pipeline)} sub={`${inr(x.k.pipeline)} unweighted`} onClick={() => drillOpps('My weighted pipeline')} icon={<Flame size={16} />} />
            <Kpi label="Open opportunities" value={num(x.k.open_opps)} sub={`${x.k.won} won · ${x.k.lost} lost`} onClick={() => drillOpps('Open opportunities')} />
            <Kpi label="Win rate" value={pct(mine?.conversion, 0)} sub="won ÷ closed in period" />
            <Kpi label="Orders booked" value={num(x.k.orders)} sub={`avg ${inr(x.k.orders ? x.k.revenue / x.k.orders : 0)}`} onClick={() => drillOrders('Orders in period')} />
            <Kpi label="Leads" value={num(x.k.new_leads)} sub={`${x.k.qualified_leads} qualified · ${x.k.converted_leads} converted`} onClick={() => openDrawer(<Drill title="My leads" kind="leads" where={`l.owner_id = $1 and l.created_at::date between $2 and $3`} params={[userId, f.from, f.to]} />)} icon={<Users size={16} />} />
            <Kpi label="Quotations submitted" value={num(x.k.quotations_submitted)} />
            <Kpi label="New customers" value={num(mine?.new_customers)} sub="first order in period" />
            <Kpi label="Follow-up compliance" value={pct(mine?.compliance, 0)} sub={`${mine?.overdue ?? 0} overdue`} tone={(mine?.compliance ?? 100) < 80 ? 'warn' : undefined} icon={<CalendarCheck size={16} />} progress={mine?.compliance} />
          </div>
        </div>

        {/* ------------------------------------------------ by category: month / quarter / year */}
        <SectionTitle sub="Every executive sells every category. Each cell shows achieved against target for that window.">By product category</SectionTitle>
        <div className="card rise overflow-hidden">
          <div className="overflow-x-auto scroll-thin">
            <table className="table min-w-[860px]">
              <thead><tr><th>Category</th><th style={{ width: '20%' }}>{W.month.label} (month)</th><th style={{ width: '20%' }}>{W.quarter.label} (quarter)</th><th style={{ width: '20%' }}>{W.year.label} (year)</th><th className="num">Pipeline</th><th className="num">Weighted</th></tr></thead>
              <tbody>
                {x.catY.map((c: any) => {
                  const m = x.catM.find((r: any) => r.id === c.id), qq = x.catQ.find((r: any) => r.id === c.id)
                  return (
                    <tr key={c.id} className="cursor-pointer" onClick={() => setFilters({ categoryId: c.id })}>
                      <td className="font-bold ink whitespace-nowrap"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />{shortCat(c.name)}</span></td>
                      <td><Cell r={m} /></td><td><Cell r={qq} /></td><td><Cell r={c} /></td>
                      <td className="num">{inr(c.pipeline)}</td><td className="num font-bold ink">{inr(c.weighted)}</td>
                    </tr>)
                })}
                <tr className="bg-[color:var(--surface-2)] font-bold"><td className="ink">All categories</td><td><Cell r={tot(x.catM)} /></td><td><Cell r={tot(x.catQ)} /></td><td><Cell r={tot(x.catY)} /></td><td className="num">{inr(tot(x.catY).pipeline)}</td><td className="num ink">{inr(tot(x.catY).weighted)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
          <Card title="Revenue contribution by category" subtitle={`Share of your ${inr(totalRev)} in the period`}>
            <Donut data={x.catPeriod.map((c: any) => ({ name: shortCat(c.name), v: c.revenue, color: c.color, id: c.id }))} label="name" value="v" height={190} center={<div><div className="text-[18px] font-extrabold ink">{inr(totalRev)}</div><div className="text-[11px] muted">credited</div></div>} onClick={(r) => drillOrders(`${r.name} orders`, `v.category_id = '${r.id}'`)} />
          </Card>
          <Card title="Pipeline and weighted pipeline by category">
            <StackedBars data={x.catPeriod.map((c: any) => ({ c: shortCat(c.name), Pipeline: c.pipeline, Weighted: c.weighted, id: c.id }))} x="c" height={220} series={[{ key: 'Pipeline', label: 'Pipeline', color: '#bfd2fb' }, { key: 'Weighted', label: 'Weighted', color: '#1e4bb0' }]} onClick={(r) => drillOpps(`${r.c} pipeline`, `v.is_open and v.category_id = '${r.id}'`)} />
          </Card>
          <Card title="Target vs achieved by category" subtitle="Selected period">
            <StackedBars data={x.catPeriod.map((c: any) => ({ c: shortCat(c.name), Target: c.target, Achieved: c.revenue }))} x="c" height={220} series={[{ key: 'Target', label: 'Target', color: '#cbd5e1' }, { key: 'Achieved', label: 'Achieved', color: '#1e4bb0' }]} />
          </Card>
        </div>

        {/* ------------------------------------------------ analytics */}
        <SectionTitle sub="Trailing twelve months">Performance trends</SectionTitle>
        <div className="grid xl:grid-cols-2 gap-4">
          <Card title="Monthly revenue vs target"><TrendChart data={x.monthly.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" series={[{ key: 'revenue', label: 'Revenue', color: '#1e4bb0' }, { key: 'target', label: 'Target', type: 'line', color: '#f59e0b' }]} /></Card>
          <Card title="Won vs lost value"><TrendChart data={x.wl.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" series={[{ key: 'won', label: 'Won', color: '#16a34a' }, { key: 'lost', label: 'Lost', color: '#dc2626' }]} /></Card>
          <Card title="Conversion funnel" subtitle="Leads and opportunities created in the period">
            <Funnel steps={[{ label: 'Leads', value: x.fn.leads }, { label: 'Engaged', value: x.fn.engaged }, { label: 'Qualified', value: x.fn.qualified }, { label: 'Opportunities', value: x.fn.opps }, { label: 'Quoted', value: x.fn.quoted }, { label: 'Won', value: x.fn.won, color: '#16a34a' }]} />
          </Card>
          <Card title="Pipeline by stage">
            <StackedBars horizontal height={Math.max(220, x.stages.length * 28)} data={x.stages.map((s: any) => ({ s: s.stage, Value: s.v, Weighted: s.w }))} x="s" series={[{ key: 'Value', label: 'Value', color: '#bfd2fb' }, { key: 'Weighted', label: 'Weighted', color: '#1e4bb0' }]} onClick={(r) => drillOpps(`Stage: ${r.s}`, `v.is_open and v.stage = '${r.s.replace(/'/g, "''")}'`)} />
          </Card>
          <Card title="Leads per month"><TrendChart money={false} data={x.leadsM.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" series={[{ key: 'leads', label: 'Leads', color: '#0ea5e9' }, { key: 'qualified', label: 'Qualified', type: 'line', color: '#7c3aed' }]} /></Card>
          <Card title="Top customers" subtitle="Credited revenue in the period"><HBars data={x.byCust} label="name" value="v" color="#1a3a8a" secondary={(r) => `${r.orders} orders`} onClick={(r) => go({ page: 'account', id: r.k })} /></Card>
        </div>
        {categories.length > 0 && <p className="mt-6 text-[12px] muted flex items-center gap-1.5"><Target size={13} />Figures use the same calculation as the MD and manager dashboards, so they always agree.</p>}
      </>}
    </div>
  )
}

function Cell({ r }: { r?: { target: number; revenue: number } }) {
  const p = r?.target ? (r.revenue / r.target) * 100 : 0
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[13px]"><b className="ink">{inr(r?.revenue)}</b><span className={clsx('text-[12px] font-bold', !r?.target ? 'muted' : p >= 100 ? 'text-emerald-600' : p >= 75 ? 'ink' : 'text-red-600')}>{r?.target ? pct(p, 0) : '—'}</span></div>
      <Progress value={p} className="mt-1" />
      <div className="text-[11.5px] muted mt-0.5">of {inr(r?.target)}</div>
    </div>
  )
}
const tot = (rows: any[]) => rows.reduce((a, r) => ({ target: a.target + r.target, revenue: a.revenue + r.revenue, pipeline: a.pipeline + r.pipeline, weighted: a.weighted + r.weighted }), { target: 0, revenue: 0, pipeline: 0, weighted: 0 })
function greeting() { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening' }
