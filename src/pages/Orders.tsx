import { useMemo, useState } from 'react'
import { Plus, Workflow } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import { date, inr, money } from '../lib/format'
import { Badge, CatChip, DataTable, Kpi, PageHeader, UserCell, type Column } from '../components/ui'
import { ORDER_FLOW, OrderDrawer, OrderForm } from '../components/order'

export default function Orders() {
  const { scopeCategories, openDrawer, can, allUsers, range } = useApp()
  const [status, setStatus] = useState('open')
  const d = useQuery(() => q(`select o.id, o.code, o.customer_po, o.order_date, o.expected_delivery, o.total, o.currency, o.total_inr, o.status, o.category_id, o.owner_id, o.erp_reference,
      c.legal_name as customer, c.country, (o.expected_delivery < current_date and o.status not in ('Delivered','Closed','Cancelled')) as late
    from crm.sales_orders o join crm.customers c on c.id = o.customer_id where ($1::uuid[] is null or o.category_id = any($1)) order by o.order_date desc`, [scopeCategories]), [scopeCategories])
  const all = d.data || []
  const rows = useMemo(() => all.filter((r: any) => status === 'all' || (status === 'open' ? !['Closed', 'Cancelled', 'Delivered'].includes(r.status) : status === 'late' ? r.late : status === 'period' ? r.order_date >= range.from && r.order_date <= range.to : r.status === status)), [all, status, range])
  const inP = all.filter((r: any) => r.order_date >= range.from && r.order_date <= range.to && r.status !== 'Cancelled')
  const sum = (a: any[]) => a.reduce((s, r) => s + Number(r.total_inr), 0)
  const cols: Column<any>[] = [
    { key: 'code', label: 'Order', render: (r) => <div><div className="font-bold ink">{r.code} · PO {r.customer_po}</div><div className="text-[12px] muted">{r.customer}</div></div>, value: (r) => `${r.code} ${r.customer_po} ${r.customer}` },
    { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} />, hideBelow: 'md' },
    { key: 'order_date', label: 'Order date', render: (r) => date(r.order_date) },
    { key: 'total_inr', label: 'Value', money: true, render: (r) => <span title={inr(r.total_inr)}>{money(r.total, r.currency, true)}</span> },
    { key: 'status', label: 'Status', render: (r) => <span className="inline-flex gap-1.5"><Badge>{r.status}</Badge>{r.late && <Badge tone="red">Late</Badge>}</span>, value: (r) => ORDER_FLOW.indexOf(r.status) },
    { key: 'expected_delivery', label: 'Delivery due', render: (r) => date(r.expected_delivery), hideBelow: 'md' },
    { key: 'erp_reference', label: 'ERP ref', hideBelow: 'lg' },
    { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} />, value: (r) => allUsers.find((u) => u.id === r.owner_id)?.full_name, hideBelow: 'md' },
  ]
  return <>
    <PageHeader title="Sales Orders" subtitle="Confirmed POs and their commercial progress. The ERP stays the system of record for dispatch, invoicing and collections."
      actions={can('orders.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<OrderForm onClose={() => openDrawer(null)} />)}><Plus size={16} />Record PO</button>} />
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <Kpi label={`Order value (${range.label})`} value={inr(sum(inP))} sub={`${inP.length} orders`} onClick={() => setStatus('period')} loading={!d.data} />
      <Kpi label="Open orders" value={all.filter((r: any) => !['Closed', 'Cancelled', 'Delivered'].includes(r.status)).length} onClick={() => setStatus('open')} loading={!d.data} />
      <Kpi label="Late against delivery date" value={all.filter((r: any) => r.late).length} tone="bad" onClick={() => setStatus('late')} loading={!d.data} />
      <Kpi label="Export share (period)" value={`${sum(inP) ? Math.round((sum(inP.filter((r: any) => r.country !== 'India')) / sum(inP)) * 100) : 0}%`} loading={!d.data} />
    </div>
    <div className="card p-4 mb-4 flex items-start gap-3 text-[13px]"><Workflow size={18} className="text-[color:var(--color-brand-600)] shrink-0 mt-0.5" />
      <p className="muted"><b className="ink">ERP integration ready.</b> Every order change is written to an integration outbox (order.created, order.status_changed) for TallyPrime or ERP sync; the ERP reference on each order links the two systems. Integrations stay optional and are switched on in Administration.</p></div>
    <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} exportName="Sales_Orders" onRow={(r) => openDrawer(<OrderDrawer id={r.id} />)}
      toolbar={<select className="input !h-9 !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="open">Open</option><option value="late">Late</option><option value="period">In selected period</option><option value="all">All</option>{[...ORDER_FLOW, 'Cancelled'].map((s) => <option key={s}>{s}</option>)}</select>} />
  </>
}
