// Consolidated dashboard for the Sales Manager, Marketing and administrators
// (Module 1): twelve KPIs and nine charts, all clickable down to the records.
import { useMemo } from 'react'
import { Activity, Briefcase, CalendarX, CheckCircle2, FileText, Flame, Inbox, Sparkles, Target, TrendingUp, Trophy, UserCheck } from 'lucide-react'
import { useApp, useQuery } from '../lib/app'
import * as A from '../lib/analytics'
import { previousPeriod } from '../lib/period'
import { inr, monthLabel, num, pct } from '../lib/format'
import { ErrorBox, Card, Kpi, PageHeader, SkeletonRows, shortCat } from '../components/ui'
import { Donut, Funnel, HBars, StackedBars, TrendChart } from '../components/charts'
import { Drill, FilterBar, drillWhere, useF, useWeights } from '../components/dash'
import { AlertsPanel } from './MDDashboard'

export default function Overview() {
  const { user, categories, go, openDrawer, can } = useApp()
  const f = useF()
  const prev = previousPeriod(f.from, f.to)
  const w = useWeights()
  const d = useQuery(async () => {
    const [k, kp, monthly, sources, fn, stages, byCat, execs, wl, leadsM, fc, alerts] = await Promise.all([
      A.kpis(f), A.kpis({ ...f, ...prev }), A.monthly(f, 12), A.leadSources(f), A.funnel(f), A.pipelineByStage(f), A.categoryTargets(f), A.execTable(f), A.wonLost(f, 12), A.leadsMonthly(f, 12), A.forecast(f), A.alerts(f),
    ])
    return { k, kp, monthly, sources, fn, stages, byCat, execs, wl, leadsM, fc, alerts }
  }, [f.from, f.to, JSON.stringify(f.cats), f.user])
  const x = d.data
  const ranked = useMemo(() => (x ? A.rank(x.execs, w) : []), [x, w])
  const g = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null)
  const dwp = drillWhere(f, 'v', 'category_id', 'user_id', 1)
  const drillOpps = (title: string, extra = 'v.is_open') => openDrawer(<Drill title={title} kind="opps" where={`${extra} and ${dwp.sql}`} params={dwp.params} />)
  const dw = drillWhere(f, 'v', 'category_id', 'user_id', 3)
  const drillOrders = (title: string, extra = 'true') => openDrawer(<Drill title={title} kind="orders" where={`v.order_date between $1 and $2 and ${dw.sql} and ${extra}`} params={[f.from, f.to, ...dw.params]} />)
  const dl = drillWhere(f, 'l', 'category_id', 'owner_id', 3)
  const drillLeads = (title: string, extra = 'true') => openDrawer(<Drill title={title} kind="leads" where={`l.created_at::date between $1 and $2 and ${dl.sql} and ${extra}`} params={[f.from, f.to, ...dl.params]} />)
  const sales = can('records.view_all') || can('records.view_team')
  const role = user.role_code === 'marketing_exec' ? 'Marketing view' : user.role_code === 'sales_manager' ? 'Sales manager view' : 'Consolidated view'

  return (
    <div>
      <PageHeader title={`Sales overview`} subtitle={`${role} · both companies, all categories unless filtered`} />
      <FilterBar />
      {d.error ? <ErrorBox error={d.error} onRetry={d.reload} /> : !x ? <SkeletonRows n={8} h={70} /> : <>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
          <Kpi label="Total leads" value={num(x.k.total_leads)} sub="all open and closed" icon={<Inbox size={16} />} onClick={() => go('leads')} />
          <Kpi label="New leads" value={num(x.k.new_leads)} delta={g(x.k.new_leads, x.kp.new_leads)} deltaLabel="vs prev." onClick={() => drillLeads('New leads')} />
          <Kpi label="Qualified leads" value={num(x.k.qualified_leads)} icon={<UserCheck size={16} />} onClick={() => drillLeads('Qualified leads', `l.status in ('Qualified','Converted')`)} />
          <Kpi label="Converted leads" value={num(x.k.converted_leads)} sub={pct(x.k.new_leads ? (x.k.converted_leads / x.k.new_leads) * 100 : 0, 0) + ' conversion'} onClick={() => drillLeads('Converted leads', `l.status = 'Converted'`)} />
          {sales && <Kpi label="Open opportunities" value={num(x.k.open_opps)} icon={<Briefcase size={16} />} onClick={() => drillOpps('Open opportunities')} />}
          {sales && <Kpi label="Pipeline value" value={inr(x.k.pipeline)} icon={<Flame size={16} />} onClick={() => drillOpps('Pipeline')} />}
          {sales && <Kpi label="Weighted pipeline" value={inr(x.k.weighted_pipeline)} icon={<Sparkles size={16} />} onClick={() => drillOpps('Weighted pipeline')} />}
          {sales && <Kpi label="Quotations submitted" value={num(x.k.quotations_submitted)} icon={<FileText size={16} />} onClick={() => go('quotations')} />}
          {sales && <Kpi label="Orders won" value={num(x.k.won)} sub={`${x.k.orders} orders booked`} icon={<Trophy size={16} />} onClick={() => drillOpps('Won in period', `v.is_won and v.closed_at::date between '${f.from}' and '${f.to}'`)} />}
          {sales && <Kpi label="Revenue" value={inr(x.k.revenue)} delta={g(x.k.revenue, x.kp.revenue)} deltaLabel="vs prev." icon={<TrendingUp size={16} />} onClick={() => drillOrders('Revenue in period')} />}
          {sales && <Kpi label="Target achievement" value={pct(x.k.target ? (x.k.revenue / x.k.target) * 100 : 0, 0)} sub={`of ${inr(x.k.target)}`} progress={x.k.target ? (x.k.revenue / x.k.target) * 100 : 0} icon={<Target size={16} />} onClick={() => go('team')} />}
          {!sales && <Kpi label="Lead conversion" value={pct(x.k.new_leads ? (x.k.converted_leads / x.k.new_leads) * 100 : 0, 0)} sub="converted ÷ new leads" />}
          <Kpi label="Overdue follow-ups" value={num(x.k.overdue_followups)} tone={x.k.overdue_followups > 10 ? 'warn' : undefined} icon={<CalendarX size={16} />} onClick={() => go('activities')} />
        </div>

        {can('dashboard.team') || can('records.view_all') ? <div className="mt-4"><AlertsPanel a={x.alerts} execs={ranked} catT={x.byCat} /></div> : null}

        <div className="grid xl:grid-cols-2 gap-4 mt-4">
          {sales && <Card title="Monthly sales performance" subtitle="Revenue vs target"><TrendChart data={x.monthly.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" series={[{ key: 'revenue', label: 'Revenue', color: '#1e4bb0' }, { key: 'target', label: 'Target', type: 'line', color: '#f59e0b' }]} /></Card>}
          <Card title="Lead source analysis" subtitle="Leads and revenue by source">
            <HBars data={x.sources} label="name" value="leads" money={false} color="#0ea5e9" secondary={(r) => `${r.qualified} qualified · ${inr(r.revenue)}`} onClick={(r) => drillLeads(`Source: ${r.name}`, `l.source_id = (select id from crm.lead_sources where name = '${String(r.name).replace(/'/g, "''")}')`)} />
          </Card>
          <Card title="Conversion funnel" subtitle="Created in the period">
            <Funnel steps={[{ label: 'Leads', value: x.fn.leads }, { label: 'Engaged', value: x.fn.engaged }, { label: 'Qualified', value: x.fn.qualified }, { label: 'Opportunities', value: x.fn.opps }, { label: 'Quoted', value: x.fn.quoted }, { label: 'Won', value: x.fn.won, color: '#16a34a' }]} />
          </Card>
          {sales && <Card title="Opportunity pipeline by stage">
            <StackedBars horizontal height={Math.max(240, x.stages.length * 28)} data={x.stages.map((s: any) => ({ s: s.stage, Value: s.v, Weighted: s.w }))} x="s" series={[{ key: 'Value', label: 'Value', color: '#bfd2fb' }, { key: 'Weighted', label: 'Weighted', color: '#1e4bb0' }]} onClick={(r) => drillOpps(`Stage: ${r.s}`, `v.is_open and v.stage = '${r.s.replace(/'/g, "''")}'`)} />
          </Card>}
          {sales && <Card title="Sales by product category">
            <Donut data={x.byCat.map((c: any) => ({ name: shortCat(c.name), v: c.revenue, color: c.color, id: c.id }))} label="name" value="v" height={220} onClick={(r) => drillOrders(`${r.name} orders`, `v.category_id = '${r.id}'`)} />
          </Card>}
          {sales && <Card title="Sales executive performance" subtitle="Credited revenue vs target">
            <StackedBars data={ranked.map((r) => ({ n: r.full_name.split(' ')[0], Target: r.target, Achieved: r.revenue, id: r.id }))} x="n" series={[{ key: 'Target', label: 'Target', color: '#cbd5e1' }, { key: 'Achieved', label: 'Achieved', color: '#1e4bb0' }]} onClick={(r) => go({ page: 'team', id: r.id })} />
          </Card>}
          {sales && <Card title="Won vs lost opportunities"><TrendChart data={x.wl.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" series={[{ key: 'won', label: 'Won', color: '#16a34a' }, { key: 'lost', label: 'Lost', color: '#dc2626' }]} /></Card>}
          <Card title="Leads trend"><TrendChart money={false} data={x.leadsM.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" series={[{ key: 'leads', label: 'Leads', type: 'area', color: '#0ea5e9' }, { key: 'qualified', label: 'Qualified', type: 'line', color: '#7c3aed' }]} /></Card>
          {sales && <Card title="Revenue forecast" subtitle="Weighted by stage probability; a prediction, not booked revenue" className="xl:col-span-2">
            <TrendChart data={x.fc.map((r: any) => ({ ...r, m: monthLabel(r.month) }))} x="m" series={[{ key: 'best', label: 'Best case', color: '#cbd5e1' }, { key: 'weighted', label: 'Weighted forecast', color: '#7c3aed' }]} />
          </Card>}
        </div>
        {categories.length === 0 && <div className="muted mt-4 flex items-center gap-2"><Activity size={14} />Loading categories…</div>}
        <p className="mt-5 text-[12px] muted flex items-center gap-1.5"><CheckCircle2 size={13} />Same calculations as the MD and executive dashboards.</p>
      </>}
    </div>
  )
}
