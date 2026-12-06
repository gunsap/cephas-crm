import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { Plus } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import { date, num, pct } from '../lib/format'
import { Badge, CatChip, DataTable, Kpi, PageHeader, UserCell, type Column } from '../components/ui'
import { SAMPLE_FLOW, SampleDrawer, SampleForm } from '../components/forms'

export default function Samples() {
  const { scopeCategories, openDrawer, can, allUsers } = useApp()
  const [status, setStatus] = useState('active')
  const d = useQuery(() => q(`select s.id, s.code, s.status, s.quantity, s.requested_at, s.dispatch_date, s.expected_feedback_date, s.courier, s.tracking_number, s.owner_id, s.evaluation_result,
      c.legal_name as customer, p.model_code, f.category_id, o.code as opp_code,
      (s.status in ('Received','Evaluation Pending') and s.expected_feedback_date < current_date) as feedback_overdue,
      (s.status in ('Requested','Internal Review','Preparation') and s.requested_at < current_date - 7) as dispatch_delayed,
      exists (select 1 from crm.sales_orders so where so.opportunity_id = s.opportunity_id and so.status <> 'Cancelled') as converted
    from crm.samples s join crm.customers c on c.id = s.customer_id join crm.products p on p.id = s.product_id join crm.product_families f on f.id = p.family_id left join crm.opportunities o on o.id = s.opportunity_id
    where ($1::uuid[] is null or f.category_id = any($1)) order by s.requested_at desc`, [scopeCategories]), [scopeCategories])
  const all = d.data || []
  const rows = useMemo(() => all.filter((r: any) => status === 'all' || (status === 'active' ? !['Approved', 'Rejected'].includes(r.status) : status === 'overdue' ? r.feedback_overdue || r.dispatch_delayed : r.status === status)), [all, status])
  const closed = all.filter((r: any) => ['Approved', 'Rejected'].includes(r.status))
  const approved = all.filter((r: any) => r.status === 'Approved')
  const cols: Column<any>[] = [
    { key: 'code', label: 'Sample', render: (r) => <div><div className="font-bold ink">{r.code} · {r.model_code}</div><div className="text-[12px] muted">{r.customer}</div></div>, value: (r) => `${r.code} ${r.customer} ${r.model_code}` },
    { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} />, hideBelow: 'md' },
    { key: 'status', label: 'Status', render: (r) => <span className="inline-flex gap-1.5"><Badge>{r.status}</Badge>{r.feedback_overdue && <Badge tone="red">Feedback overdue</Badge>}{r.dispatch_delayed && <Badge tone="amber">Dispatch delayed</Badge>}</span>, value: (r) => SAMPLE_FLOW.indexOf(r.status) },
    { key: 'quantity', label: 'Qty', num: true, render: (r) => num(r.quantity) },
    { key: 'requested_at', label: 'Requested', render: (r) => date(r.requested_at) },
    { key: 'dispatch_date', label: 'Dispatched', render: (r) => date(r.dispatch_date), hideBelow: 'lg' },
    { key: 'expected_feedback_date', label: 'Feedback due', render: (r) => <span className={clsx(r.feedback_overdue && 'text-red-600 font-bold')}>{date(r.expected_feedback_date)}</span>, hideBelow: 'md' },
    { key: 'tracking_number', label: 'Courier / tracking', value: (r) => [r.courier, r.tracking_number].filter(Boolean).join(' '), hideBelow: 'lg' },
    { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} />, value: (r) => allUsers.find((u) => u.id === r.owner_id)?.full_name, hideBelow: 'md' },
  ]
  return <>
    <PageHeader title="Samples" subtitle="Requested → internal review → preparation → dispatched → received → evaluation → approved or rejected."
      actions={can('opportunities.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<SampleForm onClose={() => openDrawer(null)} />)}><Plus size={16} />Request sample</button>} />
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
      <Kpi label="In progress" value={all.length - closed.length} onClick={() => setStatus('active')} loading={!d.data} />
      <Kpi label="Awaiting customer feedback" value={all.filter((r: any) => ['Received', 'Evaluation Pending'].includes(r.status)).length} onClick={() => setStatus('Evaluation Pending')} loading={!d.data} />
      <Kpi label="Overdue or delayed" value={all.filter((r: any) => r.feedback_overdue || r.dispatch_delayed).length} tone="bad" onClick={() => setStatus('overdue')} loading={!d.data} />
      <Kpi label="Approval rate" value={pct(closed.length ? (approved.length / closed.length) * 100 : 0)} sub={`${approved.length} of ${closed.length} evaluated`} loading={!d.data} />
      <Kpi label="Sample-to-order conversion" value={pct(approved.length ? (approved.filter((r: any) => r.converted).length / approved.length) * 100 : 0)} sub="approved samples that led to a PO" loading={!d.data} />
    </div>
    <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} exportName="Samples" onRow={(r) => openDrawer(<SampleDrawer id={r.id} />)}
      toolbar={<select className="input !h-9 !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="active">In progress</option><option value="overdue">Overdue / delayed</option><option value="all">All</option>{SAMPLE_FLOW.map((s) => <option key={s}>{s}</option>)}</select>} />
  </>
}
