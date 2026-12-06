import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { Plus } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import { date, inr, money, pct } from '../lib/format'
import { Badge, CatChip, DataTable, Kpi, PageHeader, UserCell, type Column } from '../components/ui'
import { QuotationEditor } from '../components/quotation'

const STATUSES = ['Draft', 'Internal Review', 'Approval Pending', 'Approved', 'Sent', 'Negotiation', 'Accepted', 'Rejected', 'Expired']
export default function Quotations() {
  const { scopeCategories, openDrawer, can, allUsers, range } = useApp()
  const [status, setStatus] = useState('open')
  const d = useQuery(() => q(`select qt.id, qt.number, qt.version, qt.status, qt.total, qt.currency, round(qt.total * crm.fx(qt.currency, qt.quote_date)) as total_inr, qt.quote_date, qt.valid_until, qt.category_id, qt.owner_id,
      qt.needs_approval, qt.approved_at, qt.rejection_reason, c.legal_name as customer, (qt.status in ('Sent','Negotiation') and qt.valid_until < current_date) as lapsed,
      (qt.status = 'Sent' and qt.sent_at < now() - interval '10 days') as no_feedback
    from crm.quotations qt join crm.customers c on c.id = qt.customer_id where qt.is_latest and ($1::uuid[] is null or qt.category_id = any($1)) order by qt.quote_date desc`, [scopeCategories]), [scopeCategories])
  const all = d.data || []
  const rows = useMemo(() => all.filter((r: any) => status === 'all' || (status === 'open' ? !['Accepted', 'Rejected', 'Expired'].includes(r.status) : status === 'nofb' ? r.no_feedback : r.status === status)), [all, status])
  const inPeriod = all.filter((r: any) => r.quote_date >= range.from && r.quote_date <= range.to)
  const decided = inPeriod.filter((r: any) => ['Accepted', 'Rejected', 'Expired'].includes(r.status))
  const won = decided.filter((r: any) => r.status === 'Accepted')
  const sum = (a: any[]) => a.reduce((s, r) => s + Number(r.total_inr), 0)
  const cols: Column<any>[] = [
    { key: 'number', label: 'Quotation', render: (r) => <div><div className="font-bold ink">{r.number} <span className="muted font-semibold">v{r.version}</span></div><div className="text-[12px] muted">{r.customer}</div></div>, value: (r) => `${r.number} ${r.customer}` },
    { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} />, hideBelow: 'md' },
    { key: 'status', label: 'Status', render: (r) => <span className="inline-flex gap-1.5"><Badge>{r.status}</Badge>{r.lapsed && <Badge tone="red">Validity lapsed</Badge>}{r.no_feedback && <Badge tone="amber">No feedback 10 d+</Badge>}</span> },
    { key: 'total_inr', label: 'Total', money: true, render: (r) => <span title={inr(r.total_inr)}>{money(r.total, r.currency, true)}</span> },
    { key: 'quote_date', label: 'Date', render: (r) => date(r.quote_date) },
    { key: 'valid_until', label: 'Valid until', render: (r) => <span className={clsx(r.lapsed && 'text-red-600 font-bold')}>{date(r.valid_until)}</span>, hideBelow: 'md' },
    { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} />, value: (r) => allUsers.find((u) => u.id === r.owner_id)?.full_name, hideBelow: 'md' },
  ]
  return <>
    <PageHeader title="Quotations" subtitle="Numbered by financial year, versioned on every revision, approved above each executive's authority limit."
      actions={can('quotations.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<QuotationEditor onClose={() => openDrawer(null)} />)}><Plus size={16} />New quotation</button>} />
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
      <Kpi label="Awaiting approval" value={all.filter((r: any) => r.status === 'Approval Pending').length} tone="warn" onClick={() => setStatus('Approval Pending')} loading={!d.data} />
      <Kpi label="Sent, no feedback 10+ days" value={all.filter((r: any) => r.no_feedback).length} onClick={() => setStatus('nofb')} loading={!d.data} />
      <Kpi label={`Quoted (${range.label})`} value={inr(sum(inPeriod))} sub={`${inPeriod.length} quotations`} loading={!d.data} />
      <Kpi label="Quotation conversion" value={pct(decided.length ? (won.length / decided.length) * 100 : 0)} sub="accepted ÷ decided, in period" loading={!d.data} />
      <Kpi label="Lost quotation value" value={inr(sum(decided.filter((r: any) => r.status !== 'Accepted')))} tone="bad" loading={!d.data} />
    </div>
    <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} exportName="Quotation_Register" onRow={(r) => openDrawer(<QuotationEditor id={r.id} onClose={() => openDrawer(null)} />)}
      toolbar={<select className="input !h-9 !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="open">Open</option><option value="nofb">Sent without feedback</option><option value="all">All</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>} />
  </>
}
