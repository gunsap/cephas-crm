// Managing Director dashboard: the whole group on one screen, with drill-down everywhere.
import { useMemo } from 'react'
import clsx from 'clsx'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, BellRing, Building2, ChevronRight, Clock, Flame, Gauge, Hourglass, ShieldAlert, TrendingDown, Trophy } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import * as A from '../lib/analytics'
import { previousPeriod } from '../lib/period'
import { date, inr, monthLabel, num, pct } from '../lib/format'
import { ErrorBox, Avatar, Badge, Card, CatChip, Progress, SkeletonRows, shortCat } from '../components/ui'
import { Donut, HBars, StackedBars, TrendChart } from '../components/charts'
import { Drill, FilterBar, SectionTitle, drillWhere, useF, useWeights, weightText } from '../components/dash'

export default function MDDashboard() {
  const { range, categories, companies, go, openDrawer, setFilters } = useApp()
  const f = useF()
  const prev = previousPeriod(f.from, f.to)
  const fyStart = (() => { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-04-01` })()
  const fyEnd = `${Number(fyStart.slice(0, 4)) + 1}-03-31`
  const d = useQuery(async () => {
    const [k, kPrev, kYoY, ytd, fyTarget, targetToDate, monthly, byCat, byCo, bySeg, byGeo, byCust, execs, matrix, stages, fc, catT, alerts, cust, products, catGrowth, closing] = await Promise.all([
      A.kpis(f), A.kpis({ ...f, ...prev }), A.kpis({ ...f, from: shiftY(f.from), to: shiftY(f.to) }), A.kpis({ ...f, from: fyStart, to: new Date().toISOString().slice(0, 10) }),
      A.targetFor({ ...f, from: fyStart, to: fyEnd }), A.targetFor(f, true), A.monthly(f, 12), A.revenueBy(f, 'category'), A.revenueBy(f, 'company'), A.revenueBy(f, 'customer_type', 8), A.revenueBy(f, 'country', 10),
      A.revenueBy(f, 'customer', 10), A.execTable(f), A.execCategoryMatrix(f), A.pipelineByStage(f), A.forecast(f), A.categoryTargets(f), A.alerts(f), A.customerIntel(f),
      q(`select p.model_code, p.name, f.category_id, sum(i.amount * o.fx_rate * c.share_pct / 100)::float v, sum(i.quantity * c.share_pct / 100)::float qty
         from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id join crm.order_credits c on c.order_id = o.id join crm.products p on p.id = i.product_id join crm.product_families f on f.id = p.family_id
         where o.status <> 'Cancelled' and o.order_date between $1 and $2 and ($3::uuid[] is null or o.category_id = any($3)) and ($4::uuid is null or c.user_id = $4) group by 1, 2, 3 order by v desc`, [f.from, f.to, f.cats, f.user]),
      q(`select c.id, c.name, c.color,
           coalesce((select sum(revenue_inr) from crm.v_revenue v where v.category_id = c.id and v.order_date between $1 and $2 and ($3::uuid is null or v.user_id = $3)), 0)::float as cur,
           coalesce((select sum(revenue_inr) from crm.v_revenue v where v.category_id = c.id and v.order_date between ($1::date - interval '1 year') and ($2::date - interval '1 year') and ($3::uuid is null or v.user_id = $3)), 0)::float as ly
         from crm.product_categories c where c.is_active order by c.sort`, [f.from, f.to, f.user]),
      q(`select coalesce(sum(value_inr) filter (where expected_close between date_trunc('month', current_date) and date_trunc('month', current_date) + interval '1 month - 1 day'), 0)::float this_m,
              coalesce(sum(weighted_inr) filter (where expected_close between date_trunc('month', current_date) and date_trunc('month', current_date) + interval '1 month - 1 day'), 0)::float this_w,
              coalesce(sum(value_inr) filter (where expected_close between date_trunc('month', current_date) + interval '1 month' and date_trunc('month', current_date) + interval '2 month - 1 day'), 0)::float next_m,
              coalesce(sum(weighted_inr) filter (where expected_close between date_trunc('month', current_date) + interval '1 month' and date_trunc('month', current_date) + interval '2 month - 1 day'), 0)::float next_w,
              count(distinct opportunity_id) filter (where expected_close < current_date)::int overdue, coalesce(sum(value_inr) filter (where expected_close < current_date), 0)::float overdue_v,
              count(distinct opportunity_id) filter (where extract(day from now() - stage_changed_at) > stall_days)::int stalled, coalesce(sum(value_inr) filter (where extract(day from now() - stage_changed_at) > stall_days), 0)::float stalled_v,
              count(distinct opportunity_id) filter (where coalesce(last_activity_at, created_at) < now() - interval '21 days' and probability >= 40)::int at_risk,
              coalesce(sum(value_inr) filter (where coalesce(last_activity_at, created_at) < now() - interval '21 days' and probability >= 40), 0)::float at_risk_v
         from crm.v_pipeline where is_open and ($1::uuid[] is null or category_id = any($1)) and ($2::uuid is null or user_id = $2)`, [f.cats, f.user]),
    ])
    return { k, kPrev, kYoY, ytd, fyTarget, targetToDate, monthly, byCat, byCo, bySeg, byGeo, byCust, execs, matrix, stages, fc, catT, alerts, cust, products, catGrowth, closing: closing[0] }
  }, [f.from, f.to, JSON.stringify(f.cats), f.user])

  const x = d.data
  const w = useWeights()
  const ranked = useMemo(() => (x ? A.rank(x.execs, w) : []), [x, w])
  const growth = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null)
  const dw = drillWhere(f, 'v', 'category_id', 'user_id', 3)
  const drillOrders = (title: string, extra = 'true', extraParams: unknown[] = []) => openDrawer(<Drill title={title} kind="orders" where={`v.order_date between $1 and $2 and ${dw.sql} and ${extra.replace(/\$X(\d)/g, (_, n) => `$${2 + dw.params.length + Number(n)}`)}`} params={[f.from, f.to, ...dw.params, ...extraParams]} />)
  const dwp = drillWhere(f, 'v', 'category_id', 'user_id', 1)
  const drillOpps = (title: string, extra = 'v.is_open') => openDrawer(<Drill title={title} kind="opps" where={`${extra} and ${dwp.sql}`} params={dwp.params} />)
  const ach = x ? (x.k.target ? (x.k.revenue / x.k.target) * 100 : 0) : 0
  const pace = x && x.targetToDate ? (x.k.revenue / x.targetToDate) * 100 : 0

  return (
    <div className="-mx-4 sm:-mx-6 lg:-mx-8 -mt-6">
      {/* ------------------------------------------------------------ executive band */}
      <section className="relative overflow-hidden bg-[color:var(--color-brand-950)] text-white px-4 sm:px-6 lg:px-8 pt-7 pb-8">
        <svg className="absolute inset-0 w-full h-full opacity-[.07] pointer-events-none" aria-hidden="true"><defs><pattern id="mdgrid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#7ab8ff" strokeWidth=".7" /></pattern></defs><rect width="100%" height="100%" fill="url(#mdgrid)" /></svg>
        <div className="absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,#2f63d6_0%,transparent_60%)] opacity-40 pointer-events-none" />
        <div className="relative">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
            <div>
              <div className="text-[13px] font-semibold text-[color:var(--color-mint)]">Managing Director · Group view</div>
              <h1 className="text-[30px] sm:text-[36px] leading-[1.05] font-extrabold tracking-[-0.025em] mt-1 text-balance">
                {x ? <>{inr(x.k.revenue)} booked, {pct(ach, 0)} of target</> : 'Group sales performance'}
              </h1>
              <p className="text-white/60 mt-1.5 text-[14px]">Cephas Medical and Cephas Safe Tech, all product categories, {range.label}. Revenue is credited by sales-credit share and never double counted.</p>
            </div>
          </div>
          <FilterBar dark />
          {!x ? <div className="mt-6 grid grid-cols-2 lg:grid-cols-6 gap-3">{Array.from({ length: 12 }).map((_, i) => <div key={i} className="h-24 rounded-2xl bg-white/5 animate-pulse" />)}</div> : (
            <div className="mt-6 grid grid-cols-1 xl:grid-cols-[1.25fr_2fr] gap-4">
              {/* target ring */}
              <div className="rounded-2xl bg-white/[.05] ring-1 ring-white/10 p-5 flex items-center gap-6">
                <Ring value={ach} pace={pace} />
                <div className="min-w-0 space-y-3">
                  <Big label="Revenue in period" value={inr(x.k.revenue)} delta={growth(x.k.revenue, x.kPrev.revenue)} sub="vs previous period" onClick={() => drillOrders('Revenue in period')} />
                  <div className="grid grid-cols-2 gap-4">
                    <Big small label="Target for period" value={inr(x.k.target)} sub={`Pace ${pct(pace, 0)} of pro-rata`} />
                    <Big small label="Year-on-year" value={x.kYoY.revenue ? `${(growth(x.k.revenue, x.kYoY.revenue) ?? 0) >= 0 ? '+' : ''}${pct(growth(x.k.revenue, x.kYoY.revenue), 1)}` : '—'} sub={`Same period last year ${inr(x.kYoY.revenue)}`} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Tile label="YTD revenue" value={inr(x.ytd.revenue)} sub={`FY target ${inr(x.fyTarget)}`} bar={x.fyTarget ? (x.ytd.revenue / x.fyTarget) * 100 : 0} onClick={() => setFilters({ period: 'fytd' })} />
                <Tile label="Open pipeline" value={inr(x.k.pipeline)} sub={`${x.k.open_opps} open deals`} onClick={() => drillOpps('Open pipeline')} />
                <Tile label="Weighted pipeline" value={inr(x.k.weighted_pipeline)} sub="value × stage probability" onClick={() => drillOpps('Weighted pipeline')} />
                <Tile label="Orders won" value={num(x.k.won)} sub={`${x.k.orders} orders booked`} onClick={() => drillOpps('Won in period', `v.is_won and v.closed_at::date between '${f.from}' and '${f.to}'`)} />
                <Tile label="New customers" value={num(x.k.new_customers)} sub="first order in period" onClick={() => go('accounts')} />
                <Tile label="Average deal size" value={inr(x.k.orders ? x.k.revenue / x.k.orders : 0)} sub="revenue ÷ orders" />
                <Tile label="Export revenue" value={inr(x.k.export_revenue)} sub={`${pct(x.k.revenue ? (x.k.export_revenue / x.k.revenue) * 100 : 0, 0)} of revenue`} onClick={() => drillOrders('Export revenue', 'v.is_export')} />
                <Tile label="Domestic revenue" value={inr(x.k.domestic_revenue)} sub="India" onClick={() => drillOrders('Domestic revenue', 'not v.is_export')} />
              </div>
            </div>
          )}
          {x && <p className="mt-3 text-[12px] text-white/45">Gross margin appears here once reliable cost data is integrated from the ERP; the CRM does not estimate it.</p>}
        </div>
      </section>

      <div className="px-4 sm:px-6 lg:px-8 py-6">
        {d.error ? <ErrorBox error={d.error} onRetry={d.reload} /> : !x ? <SkeletonRows n={8} h={80} /> : <>
          {/* ------------------------------------------------------------ alerts */}
          <AlertsPanel a={x.alerts} execs={ranked} catT={x.catT} />

          {/* ------------------------------------------------------------ B. group performance */}
          <SectionTitle sub="Revenue against target and last year; click a month or segment for the underlying orders">Group business performance</SectionTitle>
          <div className="grid xl:grid-cols-[2fr_1fr] gap-4">
            <Card title="Monthly revenue vs target" subtitle="Bars: revenue · line: target · dashed: same month last year" actions={<GrowthPills m={x.monthly} />}>
              <TrendChart data={x.monthly.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" height={290} onClick={(r) => { const [y, mo] = r.month.split('-').map(Number); setFilters({ period: 'custom', custom: { from: r.month + '-01', to: new Date(y, mo, 0).toISOString().slice(0, 10) } }) }}
                series={[{ key: 'revenue', label: 'Revenue', color: '#1e4bb0' }, { key: 'target', label: 'Target', type: 'line', color: '#f59e0b' }, { key: 'last_year', label: 'Last year', type: 'line', color: '#94a3b8', dashed: true }]} />
            </Card>
            <Card title="Revenue by product category" subtitle="Achievement against the category target">
              <div className="space-y-4">{x.catT.map((c: any) => (
                <button key={c.id} className="block w-full text-left group" onClick={() => setFilters({ categoryId: c.id })}>
                  <div className="flex items-center justify-between text-[13px]"><span className="font-bold ink inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />{shortCat(c.name)}</span><span className="font-extrabold ink">{inr(c.revenue)}</span></div>
                  <Progress value={c.target ? (c.revenue / c.target) * 100 : 0} className="mt-1.5" height={8} />
                  <div className="flex justify-between text-[12px] muted mt-1"><span>{pct(c.target ? (c.revenue / c.target) * 100 : 0, 0)} of {inr(c.target)}</span><span>Pipeline {inr(c.pipeline)}</span></div>
                </button>))}</div>
            </Card>
          </div>
          <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4 mt-4">
            <Card title="By group company"><Donut data={x.byCo.map((r: any) => ({ ...r, name: r.name }))} label="name" value="v" height={150} colors={['#1a3a8a', '#7ab8ff']} /></Card>
            <Card title="Domestic vs export"><Donut data={[{ name: 'Domestic', v: x.k.domestic_revenue, color: '#1e4bb0' }, { name: 'Export', v: x.k.export_revenue, color: '#f59e0b' }]} label="name" value="v" height={150} onClick={(r) => drillOrders(`${r.name} revenue`, r.name === 'Export' ? 'v.is_export' : 'not v.is_export')} /></Card>
            <Card title="By customer segment"><HBars data={x.bySeg} label="name" value="v" color="#7c3aed" onClick={(r) => drillOrders(`Segment: ${r.name}`, 'v.customer_type = $X1', [r.k])} /></Card>
            <Card title="By geography" subtitle="Top 10 countries"><HBars data={x.byGeo} label="name" value="v" color="#0ea5e9" height={260} onClick={(r) => drillOrders(`Country: ${r.name}`, 'v.country = $X1', [r.k])} /></Card>
          </div>

          {/* ------------------------------------------------------------ C. team */}
          <SectionTitle sub={`Ranked by a transparent, weighted score: ${weightText(w)}. Lead volume is not a factor.`}>Sales team performance</SectionTitle>
          <div className="card overflow-hidden rise">
            <div className="overflow-x-auto scroll-thin">
              <table className="table min-w-[1060px]">
                <thead><tr><th>#</th><th>Executive</th><th className="num">Target</th><th className="num">Achieved</th><th style={{ width: 150 }}>Achievement</th><th className="num">Pipeline</th><th className="num">Open opps</th><th className="num">Won</th><th className="num">New cust.</th><th className="num">Win rate</th><th className="num">Pending FU</th><th className="num">Score</th><th /></tr></thead>
                <tbody>{ranked.map((r) => (
                  <tr key={r.id} className="cursor-pointer" onClick={() => go({ page: 'team', id: r.id })}>
                    <td>{r.rank === 1 ? <Trophy size={16} className="text-amber-500" /> : <span className="muted font-bold">{r.rank}</span>}</td>
                    <td><span className="inline-flex items-center gap-2.5"><Avatar name={r.full_name} color={r.avatar_color} size={30} /><span><span className="block font-bold ink">{r.full_name}</span><span className="block text-[12px] muted">{r.title}</span></span></span></td>
                    <td className="num">{inr(r.target)}</td><td className="num font-bold ink">{inr(r.revenue)}</td>
                    <td><div className="flex items-center gap-2"><Progress value={r.achievement} className="flex-1" /><span className={clsx('text-[12.5px] font-bold w-11 text-right', r.achievement >= 100 ? 'text-emerald-600' : r.pace < 70 ? 'text-red-600' : 'ink')}>{pct(r.achievement, 0)}</span></div></td>
                    <td className="num">{inr(r.pipeline)}</td><td className="num">{r.open_opps}</td><td className="num">{r.won}</td><td className="num">{r.new_customers}</td><td className="num">{pct(r.conversion, 0)}</td>
                    <td className="num"><span className={clsx(r.overdue > 5 && 'text-red-600 font-bold')}>{r.pending}{r.overdue ? ` (${r.overdue} late)` : ''}</span></td>
                    <td className="num font-extrabold ink">{r.score.toFixed(0)}</td><td><ChevronRight size={16} className="muted" /></td>
                  </tr>))}
                  <tr className="bg-[color:var(--surface-2)] font-bold"><td /><td className="ink">Team total</td><td className="num">{inr(sum(ranked, 'target'))}</td><td className="num ink">{inr(sum(ranked, 'revenue'))}</td>
                    <td><span className="text-[12.5px]">{pct(sum(ranked, 'target') ? (sum(ranked, 'revenue') / sum(ranked, 'target')) * 100 : 0, 0)}</span></td><td className="num">{inr(sum(ranked, 'pipeline'))}</td><td className="num">{sum(ranked, 'open_opps')}</td><td className="num">{sum(ranked, 'won')}</td><td className="num">{sum(ranked, 'new_customers')}</td><td /><td className="num">{sum(ranked, 'pending')}</td><td /><td /></tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="grid xl:grid-cols-2 gap-4 mt-4">
            <Card title="Target vs achieved by executive" subtitle="Credited revenue in the period"><StackedBars data={ranked.map((r) => ({ n: r.full_name.split(' ')[0], Target: r.target, Achieved: r.revenue, id: r.id }))} x="n" series={[{ key: 'Target', label: 'Target', color: '#cbd5e1' }, { key: 'Achieved', label: 'Achieved', color: '#1e4bb0' }]} onClick={(r) => go({ page: 'team', id: r.id })} /></Card>
            <Card title="Executive × product category" subtitle="Achieved / target per category — every executive sells every category">
              <Matrix rows={x.matrix} categories={categories.filter((c) => !f.cats || f.cats.includes(c.id))} onClick={(u, c) => { setFilters({ categoryId: c }); go({ page: 'team', id: u }) }} />
            </Card>
          </div>

          {/* ------------------------------------------------------------ D. pipeline */}
          <SectionTitle sub="Weighted forecast = deal value × stage probability. Forecasts are predictions, not booked revenue.">Sales pipeline intelligence</SectionTitle>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-4">
            <Mini icon={<Clock size={16} />} label="Closing this month" value={inr(x.closing.this_m)} sub={`${inr(x.closing.this_w)} weighted`} onClick={() => drillOpps('Expected to close this month', `v.is_open and v.expected_close between date_trunc('month', current_date) and date_trunc('month', current_date) + interval '1 month - 1 day'`)} />
            <Mini icon={<Clock size={16} />} label="Closing next month" value={inr(x.closing.next_m)} sub={`${inr(x.closing.next_w)} weighted`} onClick={() => drillOpps('Expected to close next month', `v.is_open and v.expected_close between date_trunc('month', current_date) + interval '1 month' and date_trunc('month', current_date) + interval '2 month - 1 day'`)} />
            <Mini icon={<Flame size={16} />} label="High-value deals" value={num(x.alerts.hv.length)} sub="≥ threshold, idle 14 d+" tone="warn" onClick={() => drillOpps('High-value opportunities', `v.is_open and v.value_inr >= ${x.alerts.settings.high_value_threshold_inr}`)} />
            <Mini icon={<Hourglass size={16} />} label="Stalled" value={num(x.closing.stalled)} sub={inr(x.closing.stalled_v)} tone="warn" onClick={() => drillOpps('Stalled opportunities', `v.is_open and extract(day from now() - v.stage_changed_at) > v.stall_days`)} />
            <Mini icon={<AlertTriangle size={16} />} label="Overdue closure" value={num(x.closing.overdue)} sub={inr(x.closing.overdue_v)} tone="bad" onClick={() => drillOpps('Overdue opportunities', `v.is_open and v.expected_close < current_date`)} />
            <Mini icon={<ShieldAlert size={16} />} label="At risk" value={num(x.closing.at_risk)} sub={`${inr(x.closing.at_risk_v)} · no activity 21 d`} tone="bad" onClick={() => drillOpps('At-risk opportunities', `v.is_open and v.probability >= 40 and coalesce(v.last_activity_at, v.created_at) < now() - interval '21 days'`)} />
          </div>
          <div className="grid xl:grid-cols-[1.3fr_1fr] gap-4">
            <Card title="Stage-wise pipeline" subtitle="Open value and weighted value by stage">
              <StackedBars horizontal height={Math.max(240, x.stages.length * 30)} data={x.stages.map((s: any) => ({ s: s.stage, Value: s.v, Weighted: s.w }))} x="s" series={[{ key: 'Value', label: 'Pipeline value', color: '#bfd2fb' }, { key: 'Weighted', label: 'Weighted', color: '#1e4bb0' }]}
                onClick={(r) => drillOpps(`Stage: ${r.s}`, `v.is_open and v.stage = '${r.s.replace(/'/g, "''")}'`)} />
            </Card>
            <Card title="Weighted revenue forecast" subtitle="Next six months, by expected closure month">
              <TrendChart data={x.fc.map((r: any) => ({ ...r, m: monthLabel(r.month) }))} x="m" series={[{ key: 'best', label: 'Best case (100%)', color: '#cbd5e1' }, { key: 'weighted', label: 'Weighted forecast', color: '#7c3aed' }]} />
              <div className="mt-3 text-[12.5px] muted">Next quarter weighted forecast: <b className="ink">{inr(x.fc.slice(0, 3).reduce((s: number, r: any) => s + r.weighted, 0))}</b></div>
            </Card>
          </div>

          {/* ------------------------------------------------------------ E. product */}
          <SectionTitle sub="Product-level revenue in the period, growth versus the same period last year">Product intelligence</SectionTitle>
          <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card title="Top performing products"><HBars data={x.products.slice(0, 8).map((p: any) => ({ ...p, label: `${p.model_code}` }))} label="label" value="v" color={(r) => categories.find((c) => c.id === r.category_id)?.color || '#1e4bb0'} /></Card>
            <Card title="Category growth (YoY)">
              <div className="space-y-3">{x.catGrowth.map((c: any) => { const g = growth(c.cur, c.ly); return (
                <div key={c.id} className="flex items-center justify-between text-[13px]"><span className="inline-flex items-center gap-2 font-semibold ink"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />{shortCat(c.name)}</span>
                  <span className={clsx('inline-flex items-center gap-1 font-extrabold', g == null ? 'muted' : g >= 0 ? 'text-emerald-600' : 'text-red-600')}>{g == null ? 'new' : <>{g >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{pct(Math.abs(g), 0)}</>}</span></div>) })}</div>
              <div className="mt-4 text-[12px] muted">Fastest growing: <b className="ink">{shortCat([...x.catGrowth].sort((a: any, b: any) => (growth(b.cur, b.ly) ?? -1e9) - (growth(a.cur, a.ly) ?? -1e9))[0]?.name || '')}</b></div>
            </Card>
            <Card title="Pipeline strength vs conversion" subtitle="By category">
              <div className="space-y-3 text-[13px]">{x.catT.map((c: any) => { const pg = x.catGrowth.find((g: any) => g.id === c.id); const cover = c.target ? c.weighted / Math.max(1, c.target - c.revenue) : 0
                return <div key={c.id} className="border-b bd pb-2"><div className="font-semibold ink">{shortCat(c.name)}</div><div className="flex justify-between muted text-[12px]"><span>Weighted {inr(c.weighted)}</span><span className={cover >= 1 ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>{cover >= 1 ? 'Strong' : 'Thin'} cover {cover.toFixed(1)}×</span></div></div> })}</div>
            </Card>
            <Card title="Underperforming products" subtitle="Lowest revenue among products sold">
              <HBars data={x.products.filter((p: any) => p.v > 0).slice(-6).reverse().map((p: any) => ({ ...p, label: p.model_code }))} label="label" value="v" color="#94a3b8" />
            </Card>
          </div>

          {/* ------------------------------------------------------------ F. customers */}
          <SectionTitle sub="Concentration, retention and accounts that need attention">Customer intelligence</SectionTitle>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
            <Mini icon={<Building2 size={16} />} label="Buying customers" value={num(x.cust.buying)} sub="in period" />
            <Mini icon={<Gauge size={16} />} label="Repeat customers" value={num(x.cust.repeat)} sub={pct(x.cust.buying ? (x.cust.repeat / x.cust.buying) * 100 : 0, 0) + ' of buyers'} />
            <Mini icon={<Trophy size={16} />} label="Top-10 concentration" value={pct(x.cust.total ? (x.cust.top10 / x.cust.total) * 100 : 0, 0)} sub="of revenue" tone={x.cust.total && x.cust.top10 / x.cust.total > 0.6 ? 'warn' : undefined} />
            <Mini icon={<BellRing size={16} />} label="Retention" value={pct(x.cust.prev_buyers ? (x.cust.retained / x.cust.prev_buyers) * 100 : 0, 0)} sub="previous-period buyers who bought again" />
            <Mini icon={<TrendingDown size={16} />} label="Dormant accounts" value={num(x.cust.dormant)} sub="no order in 120 days" tone="warn" onClick={() => openDrawer(<Drill title="Dormant customers" kind="customers" where={`c.status = 'Dormant'`} params={[]} />)} />
          </div>
          <div className="grid xl:grid-cols-[1.4fr_1fr] gap-4">
            <Card title="Top 10 customers by revenue"><HBars data={x.byCust} label="name" value="v" color="#1a3a8a" secondary={(r) => `${r.orders} orders`} onClick={(r) => go({ page: 'account', id: r.k })} /></Card>
            <Card title="Customers with declining business" subtitle="Last 90 days vs the 90 days before">
              {!x.alerts.declining.length ? <div className="muted text-[13px]">No significant declines.</div> : x.alerts.declining.map((c: any) => (
                <button key={c.id} className="w-full flex items-center justify-between gap-3 py-2 border-b bd text-[13px] text-left hover:underline decoration-dotted" onClick={() => go({ page: 'account', id: c.id })}>
                  <span className="ink font-semibold truncate">{c.legal_name}</span><span className="text-red-600 font-bold whitespace-nowrap">{inr(c.prior)} → {inr(c.recent)}</span></button>))}
            </Card>
          </div>
        </>}
      </div>
    </div>
  )
}
const shiftY = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace('-02-29', '-02-28')
const sum = (a: any[], k: string) => a.reduce((s, r) => s + Number(r[k] || 0), 0)

export function Ring({ value, pace }: { value: number; pace: number }) {
  const r = 58, c = 2 * Math.PI * r, v = Math.min(100, value)
  return (
    <div className="relative shrink-0" style={{ width: 148, height: 148 }}>
      <svg width="148" height="148" className="-rotate-90"><circle cx="74" cy="74" r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="12" />
        <circle cx="74" cy="74" r={r} fill="none" stroke={value >= 100 ? '#34d399' : '#7ab8ff'} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} style={{ transition: 'stroke-dasharray .9s cubic-bezier(.2,.7,.2,1)' }} /></svg>
      <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-[30px] font-extrabold leading-none">{Math.round(value)}%</div><div className="text-[11.5px] text-white/60 mt-1">of target</div><div className={clsx('text-[11px] font-bold mt-0.5', pace >= 95 ? 'text-emerald-300' : pace >= 75 ? 'text-amber-300' : 'text-red-300')}>pace {Math.round(pace)}%</div></div></div>
    </div>
  )
}
function Big({ label, value, sub, delta, small, onClick }: { label: string; value: string; sub?: string; delta?: number | null; small?: boolean; onClick?: () => void }) {
  return (
    <button className="block text-left" onClick={onClick} disabled={!onClick}>
      <div className="text-[12px] text-white/60 font-semibold">{label}</div>
      <div className={clsx('font-extrabold tracking-[-0.02em] leading-tight whitespace-nowrap', small ? 'text-[20px]' : 'text-[34px]')}>{value}</div>
      <div className="text-[12px] text-white/55 flex items-center gap-1.5">{delta != null && <span className={clsx('inline-flex items-center font-bold', delta >= 0 ? 'text-emerald-300' : 'text-red-300')}>{delta >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(delta).toFixed(1)}%</span>}{sub}</div>
    </button>
  )
}
function Tile({ label, value, sub, bar, onClick }: { label: string; value: string; sub?: string; bar?: number; onClick?: () => void }) {
  return (
    <button onClick={onClick} disabled={!onClick} className="text-left rounded-2xl bg-white/[.05] ring-1 ring-white/10 p-4 hover:bg-white/[.08] transition-colors disabled:cursor-default">
      <div className="text-[12px] text-white/60 font-semibold">{label}</div>
      <div className="text-[21px] font-extrabold tracking-[-0.02em] mt-1 whitespace-nowrap">{value}</div>
      {sub && <div className="text-[11.5px] text-white/50 mt-0.5 truncate">{sub}</div>}
      {bar != null && <div className="mt-2 h-1 rounded-full bg-white/10"><div className="h-full rounded-full bg-[color:var(--color-mint)]" style={{ width: `${Math.min(100, bar)}%` }} /></div>}
    </button>
  )
}
function Mini({ icon, label, value, sub, tone, onClick }: { icon: React.ReactNode; label: string; value: string; sub?: string; tone?: 'warn' | 'bad'; onClick?: () => void }) {
  return (
    <button onClick={onClick} disabled={!onClick} className="card rise p-4 text-left hover:border-[color:var(--color-brand-400)] transition-colors disabled:cursor-default">
      <div className={clsx('flex items-center gap-1.5 text-[12px] font-semibold', tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'muted')}>{icon}{label}</div>
      <div className="text-[20px] font-extrabold ink mt-1 whitespace-nowrap">{value}</div>{sub && <div className="text-[12px] muted truncate">{sub}</div>}
    </button>
  )
}
function GrowthPills({ m }: { m: any[] }) {
  const last = m[m.length - 1], prev = m[m.length - 2]
  const mom = prev?.revenue ? ((last.revenue - prev.revenue) / prev.revenue) * 100 : null
  const yoy = last?.last_year ? ((last.revenue - last.last_year) / last.last_year) * 100 : null
  const P = ({ l, v }: { l: string; v: number | null }) => <span className="chip bg-[color:var(--surface-2)] ring-1 ring-inset ring-[color:var(--border)]"><span className="muted">{l}</span><b className={v == null ? 'muted' : v >= 0 ? 'text-emerald-600' : 'text-red-600'}>{v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`}</b></span>
  return <div className="flex gap-1.5"><P l="MoM" v={mom} /><P l="YoY" v={yoy} /></div>
}

export function Matrix({ rows, categories, onClick }: { rows: any[]; categories: any[]; onClick?: (user: string, cat: string) => void }) {
  const users = [...new Map(rows.map((r) => [r.user_id, r.full_name])).entries()]
  const cell = (u: string, c: string) => rows.find((r) => r.user_id === u && r.category_id === c)
  const tot = (u: string) => rows.filter((r) => r.user_id === u && categories.some((c) => c.id === r.category_id)).reduce((a, r) => ({ t: a.t + r.target, v: a.v + r.revenue }), { t: 0, v: 0 })
  return (
    <div className="overflow-x-auto scroll-thin">
      <table className="table">
        <thead><tr><th>Executive</th>{categories.map((c) => <th key={c.id} className="num"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c.color }} />{shortCat(c.name)}</span></th>)}<th className="num">Total</th></tr></thead>
        <tbody>{users.map(([u, n]) => { const t = tot(u); return (
          <tr key={u}><td className="font-semibold ink whitespace-nowrap">{n}</td>
            {categories.map((c) => { const x = cell(u, c.id); const p = x?.target ? (x.revenue / x.target) * 100 : 0
              return <td key={c.id} className="num cursor-pointer" onClick={() => onClick?.(u, c.id)}><div className="font-bold ink">{inr(x?.revenue)}</div><div className={clsx('text-[11.5px] font-semibold', p >= 100 ? 'text-emerald-600' : p >= 75 ? 'muted' : 'text-red-600')}>{pct(p, 0)} of {inr(x?.target)}</div></td> })}
            <td className="num"><div className="font-extrabold ink">{inr(t.v)}</div><div className="text-[11.5px] muted">{pct(t.t ? (t.v / t.t) * 100 : 0, 0)}</div></td></tr>) })}
          <tr className="font-bold bg-[color:var(--surface-2)]"><td className="ink">All executives</td>{categories.map((c) => { const s = rows.filter((r) => r.category_id === c.id).reduce((a, r) => ({ t: a.t + r.target, v: a.v + r.revenue }), { t: 0, v: 0 })
            return <td key={c.id} className="num"><div className="ink">{inr(s.v)}</div><div className="text-[11.5px] muted">{pct(s.t ? (s.v / s.t) * 100 : 0, 0)}</div></td> })}
            <td className="num ink">{inr(rows.filter((r) => categories.some((c) => c.id === r.category_id)).reduce((a, r) => a + r.revenue, 0))}</td></tr>
        </tbody>
      </table>
    </div>
  )
}

export function AlertsPanel({ a, execs, catT }: { a: any; execs: any[]; catT: any[] }) {
  const { openDrawer, go } = useApp()
  const below = execs.filter((e) => e.target_to_date > 0 && e.pace < a.settings.target_alert_pct)
  const poorFu = execs.filter((e) => e.compliance < a.settings.followup_compliance_min)
  const items: { tone: 'red' | 'amber'; title: string; body: string; act: () => void }[] = [
    ...below.map((e) => ({ tone: 'red' as const, title: `${e.full_name} at ${pct(e.pace, 0)} of pro-rata target`, body: `Below the ${a.settings.target_alert_pct}% threshold · ${inr(e.revenue)} of ${inr(e.target_to_date)} to date`, act: () => go({ page: 'team', id: e.id }) })),
    ...catT.filter((c) => c.target && c.revenue / c.target < a.settings.target_alert_pct / 100).map((c) => ({ tone: 'amber' as const, title: `${shortCat(c.name)} at ${pct((c.revenue / c.target) * 100, 0)} of target`, body: `${inr(c.revenue)} of ${inr(c.target)} for the period`, act: () => go(`cat-${c.name.startsWith('Industrial') ? 'glv' : c.name.startsWith('Medical Devices') ? 'med' : 'pls'}`) })),
    ...a.hv.slice(0, 3).map((o: any) => ({ tone: 'amber' as const, title: `High-value deal idle ${o.idle} days`, body: `${o.code} · ${o.title} · ${inr(o.v)}`, act: async () => { const m = await import('../components/forms'); openDrawer(<m.OpportunityDrawer id={o.id} />) } })),
    ...(a.approvals.length ? [{ tone: 'amber' as const, title: `${a.approvals.length} quotation${a.approvals.length > 1 ? 's' : ''} awaiting approval`, body: a.approvals.slice(0, 3).map((x: any) => x.number).join(', '), act: () => go('quotations') }] : []),
    ...(a.overdue.length ? [{ tone: 'red' as const, title: `${a.overdue.length}+ opportunities past their closure date`, body: a.overdue.slice(0, 2).map((o: any) => `${o.code} (${inr(o.v)})`).join(', '), act: () => go('opportunities') }] : []),
    ...poorFu.map((e) => ({ tone: 'amber' as const, title: `${e.full_name}: follow-up compliance ${pct(e.compliance, 0)}`, body: `${e.overdue} follow-ups overdue`, act: () => go({ page: 'team', id: e.id }) })),
    ...a.lost.slice(0, 2).map((o: any) => ({ tone: 'red' as const, title: `Major deal lost: ${inr(o.v)}`, body: `${o.code} · ${o.loss_reason}`, act: async () => { const m = await import('../components/forms'); openDrawer(<m.OpportunityDrawer id={o.id} />) } })),
    ...a.declining.slice(0, 2).map((c: any) => ({ tone: 'amber' as const, title: `Declining: ${c.legal_name}`, body: `${inr(c.prior)} → ${inr(c.recent)} (90-day windows)`, act: () => go({ page: 'account', id: c.id }) })),
  ]
  return (
    <Card title={<span className="flex items-center gap-2"><BellRing size={16} className="text-[color:var(--color-brand-600)]" />Management alerts <Badge tone={items.length ? 'red' : 'green'}>{items.length}</Badge></span>} subtitle="Thresholds are configurable in Administration → Settings. Click an alert to act on it.">
      {!items.length ? <div className="text-[13px] muted">Nothing needs your attention right now.</div> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2">
          {items.slice(0, 12).map((i, k) => (
            <button key={k} onClick={i.act} className={clsx('text-left rounded-xl p-3 border-l-[3px] hover:bg-[color:var(--color-brand-50)]/60 dark:hover:bg-white/5 transition-colors surface-2', i.tone === 'red' ? 'border-red-500' : 'border-amber-400')}>
              <div className="text-[13px] font-bold ink">{i.title}</div><div className="text-[12px] muted truncate">{i.body}</div>
            </button>))}
        </div>)}
    </Card>
  )
}
