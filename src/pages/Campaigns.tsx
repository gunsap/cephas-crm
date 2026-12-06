import { useState } from 'react'
import { Plus } from 'lucide-react'
import { q } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { date, inr, num, pct } from '../lib/format'
import { Badge, CatChip, DataTable, Drawer, Field, Kpi, PageHeader, type Column } from '../components/ui'

const TYPES = ['Email Campaign', 'LinkedIn Campaign', 'Exhibition', 'International Trade Show', 'Product Launch', 'Distributor Development', 'Digital Marketing']
export default function Campaigns() {
  const { openDrawer, can, categories } = useApp()
  const d = useQuery(() => q(`select c.*,
      (select count(*) from crm.leads l where l.campaign_id = c.id)::int as leads,
      (select count(*) from crm.leads l where l.campaign_id = c.id and l.status in ('Qualified','Converted'))::int as qualified,
      (select count(*) from crm.opportunities o where o.campaign_id = c.id or o.lead_id in (select id from crm.leads where campaign_id = c.id))::int as opps,
      (select count(distinct so.id) from crm.sales_orders so join crm.opportunities o on o.id = so.opportunity_id where so.status <> 'Cancelled' and (o.campaign_id = c.id or o.lead_id in (select id from crm.leads where campaign_id = c.id)))::int as orders,
      coalesce((select sum(so.total_inr) from crm.sales_orders so join crm.opportunities o on o.id = so.opportunity_id where so.status <> 'Cancelled' and (o.campaign_id = c.id or o.lead_id in (select id from crm.leads where campaign_id = c.id))), 0) as revenue
    from crm.campaigns c order by c.start_date desc`), [])
  const rows = (d.data || []).map((r: any) => ({ ...r, roi: r.budget_inr ? ((r.revenue - r.budget_inr) / r.budget_inr) * 100 : null, cpl: r.leads ? r.budget_inr / r.leads : null }))
  const sum = (k: string) => rows.reduce((s: number, r: any) => s + Number(r[k] || 0), 0)
  const cols: Column<any>[] = [
    { key: 'name', label: 'Campaign', render: (r) => <div><div className="font-bold ink">{r.name}</div><div className="text-[12px] muted">{r.code} · {r.campaign_type}</div></div> },
    { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} />, hideBelow: 'md' },
    { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    { key: 'start_date', label: 'Dates', render: (r) => `${date(r.start_date)} – ${date(r.end_date)}`, hideBelow: 'lg' },
    { key: 'budget_inr', label: 'Budget', money: true, render: (r) => inr(r.budget_inr) },
    { key: 'leads', label: 'Leads', num: true }, { key: 'qualified', label: 'Qualified', num: true, hideBelow: 'md' }, { key: 'opps', label: 'Opps', num: true, hideBelow: 'md' }, { key: 'orders', label: 'Orders', num: true },
    { key: 'revenue', label: 'Revenue', money: true, render: (r) => inr(r.revenue) },
    { key: 'roi', label: 'ROI', num: true, render: (r) => <span className={r.roi == null ? 'muted' : r.roi >= 0 ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>{r.roi == null ? '—' : pct(r.roi, 0)}</span> },
  ]
  return <>
    <PageHeader title="Campaigns" subtitle="Leads, qualified leads, opportunities, orders and revenue are traced back to the campaign that sourced them."
      actions={can('campaigns.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<CampaignForm />)}><Plus size={16} />New campaign</button>} />
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <Kpi label="Campaign spend" value={inr(sum('budget_inr'))} loading={!d.data} />
      <Kpi label="Leads generated" value={num(sum('leads'))} sub={`${num(sum('qualified'))} qualified`} loading={!d.data} />
      <Kpi label="Revenue attributed" value={inr(sum('revenue'))} sub={`${num(sum('orders'))} orders`} loading={!d.data} />
      <Kpi label="Overall ROI" value={pct(sum('budget_inr') ? ((sum('revenue') - sum('budget_inr')) / sum('budget_inr')) * 100 : 0, 0)} loading={!d.data} />
    </div>
    <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} exportName="Campaigns" onRow={(r) => can('campaigns.manage') && openDrawer(<CampaignForm c={r} />)} />
  </>
}

function CampaignForm({ c }: { c?: any }) {
  const { openDrawer, categories, user } = useApp()
  const { run, busy } = useAction()
  const [f, setF] = useState<any>(c || { name: '', campaign_type: TYPES[0], category_id: '', start_date: new Date().toISOString().slice(0, 10), end_date: '', budget_inr: 0, status: 'Planned', description: '' })
  const save = () => run(() => c
    ? q(`update crm.campaigns set name=$2, campaign_type=$3, category_id=$4, start_date=$5, end_date=$6, budget_inr=$7, status=$8, description=$9 where id=$1`, [c.id, f.name, f.campaign_type, f.category_id || null, f.start_date, f.end_date || null, f.budget_inr, f.status, f.description || null])
    : q(`insert into crm.campaigns(name, campaign_type, category_id, start_date, end_date, budget_inr, status, description, owner_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [f.name, f.campaign_type, f.category_id || null, f.start_date, f.end_date || null, f.budget_inr, f.status, f.description || null, user.id]), 'Campaign saved').then((r) => r !== undefined && openDrawer(null))
  return (
    <Drawer title={c ? c.name : 'New campaign'} onClose={() => openDrawer(null)} width={620} footer={<><button className="btn btn-outline" onClick={() => openDrawer(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !f.name.trim()} onClick={save}>Save</button></>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name" required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Type"><select className="input" value={f.campaign_type} onChange={(e) => setF({ ...f, campaign_type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Product category"><select className="input" value={f.category_id || ''} onChange={(e) => setF({ ...f, category_id: e.target.value })}><option value="">All categories</option>{categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Start date"><input className="input" type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
        <Field label="End date"><input className="input" type="date" value={f.end_date || ''} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
        <Field label="Budget (INR)"><input className="input" type="number" min={0} value={f.budget_inr} onChange={(e) => setF({ ...f, budget_inr: e.target.value })} /></Field>
        <Field label="Status"><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['Planned', 'Active', 'Completed', 'Cancelled'].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Description" className="sm:col-span-2"><textarea className="input" value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
    </Drawer>
  )
}
