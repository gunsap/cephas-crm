import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { ArrowLeft, Building2, FileUp, Globe, Mail, MapPin, Pencil, Phone, Plus, Star, Trash2, Download } from 'lucide-react'
import { bytes as toBytes, one, q, tx } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { ago, date, dateTime, inr, monthLabel, money, num } from '../lib/format'
import { saveFile } from '../lib/exporter'
import { Badge, CatChip, Card, DataTable, Empty, Field, Kpi, Modal, PageHeader, SkeletonRows, Stat, Tabs, UserCell, shortCat, type Column } from '../components/ui'
import { ActivityForm, CustomerForm, CUSTOMER_TYPES, LeadDrawer, MiniList, OpportunityDrawer, OpportunityForm, SampleDrawer, Timeline } from '../components/forms'
import { QuotationEditor } from '../components/quotation'
import { OrderDrawer } from '../components/order'
import { TrendChart } from '../components/charts'

export default function Accounts() {
  const { scopeCategories, openDrawer, go, can, allUsers } = useApp()
  const [type, setType] = useState('all'); const [status, setStatus] = useState('all'); const [tier, setTier] = useState('all'); const [region, setRegion] = useState('all')
  const d = useQuery(() => q(`
    select c.id, c.code, c.legal_name, c.customer_type, c.industry, c.country, c.city, c.status, c.key_account_tier, c.owner_id, c.annual_potential, c.is_sample,
      coalesce((select sum(total_inr) from crm.sales_orders o where o.customer_id = c.id and o.status <> 'Cancelled' and o.order_date >= crm.fy_start(current_date) and ($1::uuid[] is null or o.category_id = any($1))), 0) as fy_revenue,
      coalesce((select sum(total_inr) from crm.sales_orders o where o.customer_id = c.id and o.status <> 'Cancelled' and ($1::uuid[] is null or o.category_id = any($1))), 0) as lifetime,
      (select max(order_date) from crm.sales_orders o where o.customer_id = c.id and o.status <> 'Cancelled') as last_order,
      (select count(*) from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where o.customer_id = c.id and not s.is_won and not s.is_lost)::int as open_opps,
      array(select r.category_id from crm.customer_category_relationships r where r.customer_id = c.id) as cats
    from crm.customers c
    where ($1::uuid[] is null or exists (select 1 from crm.customer_category_relationships r where r.customer_id = c.id and r.category_id = any($1)))
    order by c.legal_name`, [scopeCategories]), [scopeCategories])
  const rows = useMemo(() => (d.data || []).filter((r: any) => (type === 'all' || r.customer_type === type) && (status === 'all' || r.status === status) && (tier === 'all' || r.key_account_tier === tier) && (region === 'all' || (region === 'domestic' ? r.country === 'India' : r.country !== 'India'))), [d.data, type, status, tier, region])
  const all = d.data || []
  const cols: Column<any>[] = [
    { key: 'legal_name', label: 'Account', render: (r) => <div><div className="font-bold ink">{r.legal_name}</div><div className="text-[12px] muted">{r.code} · {r.customer_type}</div></div> },
    { key: 'cats', label: 'Categories', render: (r) => <div className="flex flex-col gap-0.5">{r.cats.map((c: string) => <CatChip key={c} id={c} />)}</div>, value: (r) => r.cats.length, hideBelow: 'md', sortable: false, exportable: false },
    { key: 'country', label: 'Country', hideBelow: 'md' },
    { key: 'key_account_tier', label: 'Tier', render: (r) => <Badge>{r.key_account_tier}</Badge> },
    { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    { key: 'fy_revenue', label: 'FY revenue', money: true, render: (r) => inr(r.fy_revenue) },
    { key: 'lifetime', label: 'Lifetime', money: true, render: (r) => inr(r.lifetime), hideBelow: 'lg' },
    { key: 'open_opps', label: 'Open deals', num: true, hideBelow: 'lg' },
    { key: 'last_order', label: 'Last order', render: (r) => date(r.last_order), hideBelow: 'lg' },
    { key: 'owner_id', label: 'Owner', render: (r) => <UserCell id={r.owner_id} />, value: (r) => allUsers.find((u) => u.id === r.owner_id)?.full_name, hideBelow: 'md' },
  ]
  return (
    <>
      <PageHeader title="Accounts" subtitle="One customer master for the whole group. Each account keeps a separate relationship for every product category."
        actions={can('customers.create') && <button className="btn btn-primary" onClick={() => openDrawer(<CustomerForm onClose={() => openDrawer(null)} />)}><Plus size={16} />New customer</button>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Kpi label="Accounts" value={num(all.length)} loading={!d.data} />
        <Kpi label="Active" value={num(all.filter((r: any) => r.status === 'Active').length)} onClick={() => setStatus('Active')} loading={!d.data} />
        <Kpi label="Dormant (no order in 120 days)" value={num(all.filter((r: any) => r.status === 'Dormant').length)} tone="warn" onClick={() => setStatus('Dormant')} loading={!d.data} />
        <Kpi label="Multi-category accounts" value={num(all.filter((r: any) => r.cats.length > 1).length)} sub="buying from 2+ categories" loading={!d.data} />
      </div>
      <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} exportName="Accounts" onRow={(r) => go({ page: 'account', id: r.id })} initialSort={{ key: 'fy_revenue', dir: 'desc' }}
        toolbar={<>
          <select className="input !h-9 !w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Customer type"><option value="all">All customer types</option>{CUSTOMER_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <select className="input !h-9 !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="all">All statuses</option>{['Prospect', 'Active', 'Dormant', 'Inactive'].map((t) => <option key={t}>{t}</option>)}</select>
          <select className="input !h-9 !w-auto" value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Tier"><option value="all">All tiers</option>{['Strategic', 'Key', 'Growth', 'Standard'].map((t) => <option key={t}>{t}</option>)}</select>
          <select className="input !h-9 !w-auto" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region"><option value="all">Domestic and export</option><option value="domestic">Domestic</option><option value="export">Export</option></select>
        </>} />
    </>
  )
}

export function Account360({ id }: { id: string }) {
  const { go, openDrawer, can, categories, user } = useApp()
  const [tab, setTab] = useState('overview')
  const back = () => openDrawer(null)
  const d = useQuery(async () => {
    const c = await one(`select c.*, u.full_name as owner_name from crm.customers c join crm.users u on u.id = c.owner_id where c.id = $1`, [id])
    if (!c) return null
    const [rels, contacts, opps, quotes, orders, samples, acts, leads, trend, products, feedback, files, nextFu] = await Promise.all([
      q(`select r.*, (select coalesce(sum(total_inr),0) from crm.sales_orders o where o.customer_id = r.customer_id and o.category_id = r.category_id and o.status <> 'Cancelled') as revenue,
           (select coalesce(sum(total_inr),0) from crm.sales_orders o where o.customer_id = r.customer_id and o.category_id = r.category_id and o.status <> 'Cancelled' and o.order_date >= crm.fy_start(current_date)) as fy_revenue,
           (select coalesce(sum(o.value * crm.fx(o.currency, current_date)),0) from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where o.customer_id = r.customer_id and o.category_id = r.category_id and not s.is_won and not s.is_lost) as pipeline
         from crm.customer_category_relationships r where customer_id = $1`, [id]),
      q(`select * from crm.customer_contacts where customer_id = $1 order by is_primary desc, full_name`, [id]),
      q(`select o.id, o.code, o.title, o.category_id, o.value, o.currency, o.expected_close, o.owner_id, s.name as stage, s.is_won, s.is_lost, o.probability from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where customer_id = $1 order by o.created_at desc`, [id]),
      q(`select id, number, version, status, total, currency, quote_date, category_id from crm.quotations where customer_id = $1 and is_latest order by quote_date desc`, [id]),
      q(`select id, code, customer_po, order_date, total, currency, total_inr, status, category_id from crm.sales_orders where customer_id = $1 order by order_date desc`, [id]),
      q(`select s.id, s.code, s.status, s.requested_at, p.model_code from crm.samples s join crm.products p on p.id = s.product_id where customer_id = $1 order by requested_at desc`, [id]),
      q(`select a.*, coalesce(o.code, l.code) as link from crm.activities a left join crm.opportunities o on o.id = a.opportunity_id left join crm.leads l on l.id = a.lead_id where a.customer_id = $1 or a.opportunity_id in (select id from crm.opportunities where customer_id = $1) order by coalesce(completed_at, due_at) desc limit 80`, [id]),
      q(`select id, code, status, category_id, created_at, interested_products from crm.leads where customer_id = $1 order by created_at desc`, [id]),
      q(`select to_char(date_trunc('month', order_date), 'YYYY-MM') m, category_id, sum(total_inr) v from crm.sales_orders where customer_id = $1 and status <> 'Cancelled' and order_date >= date_trunc('month', current_date) - interval '17 months' group by 1, 2 order by 1`, [id]),
      q(`select p.model_code, p.name, sum(i.quantity) qty, sum(i.amount * o.fx_rate) v from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id join crm.products p on p.id = i.product_id where o.customer_id = $1 and o.status <> 'Cancelled' group by 1, 2 order by v desc limit 6`, [id]),
      q(`select * from crm.customer_feedback where customer_id = $1 order by created_at desc`, [id]),
      q(`select a.id, a.file_name, a.mime_type, a.size_bytes, a.doc_type, a.uploaded_at, u.full_name from crm.attachments a left join crm.users u on u.id = a.uploaded_by where entity = 'customer' and entity_id = $1 order by uploaded_at desc`, [id]),
      one(`select subject, due_at from crm.activities where completed_at is null and (customer_id = $1 or opportunity_id in (select id from crm.opportunities where customer_id = $1)) order by due_at limit 1`, [id]),
    ])
    return { c, rels, contacts, opps, quotes, orders, samples, acts, leads, trend, products, feedback, files, nextFu }
  }, [id])
  if (d.loading && !d.data) return <SkeletonRows n={10} h={60} />
  if (!d.data) return <Card><Empty icon={<Building2 />} title="Account not available" text="It may not be assigned to you, or it was removed." action={<button className="btn btn-outline" onClick={() => go('accounts')}>Back to accounts</button>} /></Card>
  const { c, rels, contacts, opps, quotes, orders, samples, acts, leads, trend, products, feedback, files, nextFu } = d.data
  const valid = orders.filter((o: any) => o.status !== 'Cancelled')
  const lifetime = valid.reduce((s: number, o: any) => s + Number(o.total_inr), 0)
  const pipeline = rels.reduce((s: number, r: any) => s + Number(r.pipeline), 0)
  const months: any[] = []
  const map: Record<string, any> = {}
  for (const t of trend) { map[t.m] ??= { m: monthLabel(t.m) }; map[t.m][t.category_id] = Number(t.v) }
  Object.keys(map).sort().forEach((k) => months.push(map[k]))
  const fyRev = rels.reduce((s: number, r: any) => s + Number(r.fy_revenue), 0)
  return (
    <>
      <button className="btn btn-ghost btn-sm mb-2 -ml-2" onClick={() => go('accounts')}><ArrowLeft size={15} />Accounts</button>
      <div className="card p-5 sm:p-6 mb-5 rise relative overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/3 bg-gradient-to-l from-[color:var(--color-brand-50)] to-transparent dark:from-white/[.03] pointer-events-none" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="h-14 w-14 rounded-2xl bg-[color:var(--color-brand-700)] text-white grid place-items-center font-extrabold text-[20px] shrink-0">{c.legal_name.slice(0, 2).toUpperCase()}</div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h1 className="text-[24px] font-extrabold ink tracking-[-0.02em]">{c.legal_name}</h1><Badge>{c.status}</Badge><Badge>{c.key_account_tier}</Badge>{c.is_sample && <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Sample</span>}</div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] muted">
                <span>{c.code}</span><span>{c.customer_type}{c.industry ? ` · ${c.industry}` : ''}</span>
                <span className="inline-flex items-center gap-1"><MapPin size={13} />{[c.city, c.state, c.country].filter(Boolean).join(', ')}</span>
                {c.website && <a className="inline-flex items-center gap-1 hover:underline" href={c.website} target="_blank" rel="noreferrer"><Globe size={13} />{c.website.replace(/^https?:\/\//, '')}</a>}
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-[12.5px]"><span className="muted">Owner</span><UserCell id={c.owner_id} /><span className="muted ml-3">Terms</span><span className="ink font-semibold">{c.payment_terms || '—'}</span><span className="muted ml-3">{c.country === 'India' ? 'GSTIN' : 'Tax ID'}</span><span className="ink font-semibold">{c.tax_id || '—'}</span></div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('customers.edit') && <button className="btn btn-outline" onClick={() => openDrawer(<CustomerForm id={id} onClose={back} />)}><Pencil size={15} />Edit</button>}
            {can('opportunities.manage') && <button className="btn btn-outline" onClick={() => openDrawer(<ActivityForm link={{ customer_id: id }} onClose={back} />)}><Phone size={15} />Log activity</button>}
            {can('opportunities.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<OpportunityForm customerId={id} onClose={back} />)}><Plus size={15} />Opportunity</button>}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <Kpi label="Revenue this FY" value={inr(fyRev)} />
        <Kpi label="Lifetime revenue" value={inr(lifetime)} sub={`${valid.length} orders`} />
        <Kpi label="Open pipeline" value={inr(pipeline)} sub={`${opps.filter((o: any) => !o.is_won && !o.is_lost).length} open deals`} />
        <Kpi label="Last order" value={valid[0] ? date(valid[0].order_date) : '—'} sub={valid[0] ? ago(valid[0].order_date) : 'No orders yet'} tone={valid[0] && (Date.now() - Date.parse(valid[0].order_date)) / 864e5 > 120 ? 'warn' : undefined} />
        <Kpi label="Next follow-up" value={nextFu ? date(nextFu.due_at) : 'None'} sub={nextFu?.subject} tone={nextFu && new Date(nextFu.due_at) < new Date() ? 'bad' : !nextFu ? 'warn' : undefined} />
      </div>
      <div className="grid md:grid-cols-3 gap-3 mb-5">
        {categories.map((cat) => {
          const r = rels.find((x: any) => x.category_id === cat.id)
          return (
            <div key={cat.id} className={clsx('card p-4 rise', !r && 'opacity-60')} style={{ borderTop: `3px solid ${cat.color}` }}>
              <div className="flex items-center justify-between"><span className="font-bold ink">{shortCat(cat.name)}</span>{r ? <Badge>{r.status}</Badge> : <span className="text-[12px] faint">No relationship</span>}</div>
              {r && <div className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                <Stat label="FY revenue" value={inr(r.fy_revenue)} /><Stat label="Pipeline" value={inr(r.pipeline)} /><Stat label="Last order" value={r.last_order_at ? date(r.last_order_at) : '—'} />
              </div>}
              {r && <div className="mt-2 text-[12px] muted">Customer since {date(r.first_order_at || r.first_enquiry_at)} · <UserCell id={r.owner_id} /></div>}
            </div>)
        })}
      </div>
      <div className="card px-5 pt-1 mb-5">
        <Tabs value={tab} onChange={setTab} tabs={[{ key: 'overview', label: 'Overview' }, { key: 'contacts', label: 'Contacts', count: contacts.length }, { key: 'opps', label: 'Opportunities', count: opps.length },
          { key: 'quotes', label: 'Quotations', count: quotes.length }, { key: 'orders', label: 'Orders', count: orders.length }, { key: 'samples', label: 'Samples', count: samples.length },
          { key: 'activity', label: 'Communications', count: acts.length }, { key: 'leads', label: 'Enquiries', count: leads.length }, { key: 'feedback', label: 'Complaints & feedback', count: feedback.length }, { key: 'files', label: 'Documents', count: files.length }]} />
        <div className="py-5">
          {tab === 'overview' && (
            <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6">
              <div><h4 className="font-bold ink mb-2">Monthly revenue by product category</h4>
                {months.length ? <TrendChart data={months} x="m" series={categories.map((k) => ({ key: k.id, label: shortCat(k.name), color: k.color, stack: 's' }))} /> : <Empty title="No orders in the last 18 months" />}</div>
              <div><h4 className="font-bold ink mb-2">Top products bought</h4>
                {!products.length ? <div className="muted text-[13px]">No purchases yet.</div> : <div className="space-y-2">{products.map((p: any) => (
                  <div key={p.model_code} className="flex items-center justify-between text-[13px] border-b bd pb-2"><div><b className="ink">{p.model_code}</b> <span className="muted">{p.name}</span><div className="text-[12px] faint">{num(p.qty)} units</div></div><b className="ink">{inr(p.v)}</b></div>))}</div>}
                <h4 className="font-bold ink mt-5 mb-1">Profitability</h4>
                <p className="text-[12.5px] muted">Margin appears here once reliable cost data is integrated from the ERP. Revenue figures above are CRM order values in INR at the order-date exchange rate.</p>
              </div>
            </div>)}
          {tab === 'contacts' && <Contacts360 customerId={id} contacts={contacts} />}
          {tab === 'opps' && <MiniList rows={opps} empty="No opportunities." onClick={(o) => openDrawer(<OpportunityDrawer id={o.id} />)} render={(o) => <><span className="font-semibold ink w-20">{o.code}</span><span className="ink">{o.title}</span><CatChip id={o.category_id} /><span className="font-bold">{money(o.value, o.currency, true)}</span><Badge tone={o.is_won ? 'green' : o.is_lost ? 'red' : 'sky'}>{o.stage}</Badge></>} />}
          {tab === 'quotes' && <MiniList rows={quotes} empty="No quotations." onClick={(x) => openDrawer(<QuotationEditor id={x.id} onClose={back} />)} render={(x) => <><span className="font-semibold ink">{x.number} v{x.version}</span><span className="muted">{date(x.quote_date)}</span><CatChip id={x.category_id} /><span className="font-bold">{money(x.total, x.currency, true)}</span><Badge>{x.status}</Badge></>} />}
          {tab === 'orders' && <MiniList rows={orders} empty="No orders." onClick={(x) => openDrawer(<OrderDrawer id={x.id} />)} render={(x) => <><span className="font-semibold ink w-20">{x.code}</span><span className="muted">PO {x.customer_po} · {date(x.order_date)}</span><CatChip id={x.category_id} /><span className="font-bold">{money(x.total, x.currency, true)}</span><Badge>{x.status}</Badge></>} />}
          {tab === 'samples' && <MiniList rows={samples} empty="No samples." onClick={(x) => openDrawer(<SampleDrawer id={x.id} />)} render={(x) => <><span className="font-semibold ink">{x.code}</span><span className="muted">{x.model_code} · {date(x.requested_at)}</span><Badge>{x.status}</Badge></>} />}
          {tab === 'activity' && <Timeline items={acts} showLink />}
          {tab === 'leads' && <MiniList rows={leads} empty="No enquiries linked." onClick={(x) => openDrawer(<LeadDrawer id={x.id} />)} render={(x) => <><span className="font-semibold ink">{x.code}</span><span className="muted">{x.interested_products} · {date(x.created_at)}</span><CatChip id={x.category_id} /><Badge>{x.status}</Badge></>} />}
          {tab === 'feedback' && <Feedback360 customerId={id} rows={feedback} />}
          {tab === 'files' && <Files360 customerId={id} rows={files} />}
        </div>
      </div>
    </>
  )
}

function Contacts360({ customerId, contacts }: { customerId: string; contacts: any[] }) {
  const { can } = useApp()
  const { run, busy } = useAction()
  const [edit, setEdit] = useState<any>(null)
  const save = () => run(() => tx(async (t) => {
    if (edit.is_primary) await t.query(`update crm.customer_contacts set is_primary = false where customer_id = $1 and id is distinct from $2`, [customerId, edit.id || null])
    if (edit.id) await t.query(`update crm.customer_contacts set full_name=$2, designation=$3, email=$4, phone=$5, is_primary=$6 where id=$1`, [edit.id, edit.full_name, edit.designation || null, edit.email || null, edit.phone || null, edit.is_primary])
    else await t.query(`insert into crm.customer_contacts(customer_id, full_name, designation, email, phone, is_primary) values ($1,$2,$3,$4,$5,$6)`, [customerId, edit.full_name, edit.designation || null, edit.email || null, edit.phone || null, edit.is_primary])
  }), 'Contact saved').then((r) => r !== undefined && setEdit(null))
  return (
    <>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {contacts.map((p) => (
          <div key={p.id} className="rounded-xl border bd p-4">
            <div className="flex items-start justify-between gap-2"><div><div className="font-bold ink flex items-center gap-1.5">{p.full_name}{p.is_primary && <Star size={13} className="text-amber-500 fill-amber-500" />}</div><div className="text-[12.5px] muted">{p.designation || '—'}</div></div>
              {can('customers.edit') && <button className="btn btn-ghost btn-sm !px-1.5" onClick={() => setEdit(p)} aria-label="Edit contact"><Pencil size={14} /></button>}</div>
            <div className="mt-3 space-y-1 text-[12.5px]">{p.email && <div className="flex items-center gap-2 muted"><Mail size={13} /><span className="ink truncate">{p.email}</span></div>}{p.phone && <div className="flex items-center gap-2 muted"><Phone size={13} /><span className="ink">{p.phone}</span></div>}</div>
          </div>))}
        {can('customers.edit') && <button className="rounded-xl border-2 border-dashed bd p-4 muted font-semibold hover:border-[color:var(--color-brand-400)] hover:text-[color:var(--ink)] min-h-[110px]" onClick={() => setEdit({ full_name: '', designation: '', email: '', phone: '', is_primary: !contacts.length })}><Plus size={16} className="mx-auto mb-1" />Add contact</button>}
      </div>
      {edit && <Modal title={edit.id ? 'Edit contact' : 'New contact'} onClose={() => setEdit(null)} footer={<><button className="btn btn-outline" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !edit.full_name.trim()} onClick={save}>Save</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Full name" required><input className="input" value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
          <Field label="Designation"><input className="input" value={edit.designation || ''} onChange={(e) => setEdit({ ...edit, designation: e.target.value })} /></Field>
          <Field label="E-mail"><input className="input" value={edit.email || ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
          <Field label="Phone"><input className="input" value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-[13px] font-semibold ink"><input type="checkbox" className="accent-[#b8481a]" checked={edit.is_primary} onChange={(e) => setEdit({ ...edit, is_primary: e.target.checked })} />Primary contact</label>
        </div></Modal>}
    </>
  )
}

function Feedback360({ customerId, rows }: { customerId: string; rows: any[] }) {
  const { user, categories } = useApp()
  const { run, busy } = useAction()
  const [f, setF] = useState<any>(null)
  return (
    <>
      {!rows.length && <div className="muted text-[13px] mb-3">No complaints or feedback recorded.</div>}
      <div className="space-y-2 mb-3">{rows.map((r) => (
        <div key={r.id} className="rounded-xl border bd p-3.5 flex flex-wrap items-center gap-3 text-[13px]">
          <Badge tone={r.kind === 'Complaint' ? 'red' : r.kind === 'Compliment' ? 'green' : 'sky'}>{r.kind}</Badge>
          <div className="flex-1 min-w-[200px]"><div className="font-semibold ink">{r.subject}</div><div className="text-[12px] muted">{date(r.created_at)} · severity {r.severity}{r.resolved_at ? ` · resolved ${date(r.resolved_at)}` : ''}</div></div>
          <CatChip id={r.category_id} /><Badge tone={r.status === 'Resolved' ? 'green' : r.status === 'Open' ? 'amber' : 'sky'}>{r.status}</Badge>
          {r.status !== 'Resolved' && <button className="btn btn-sm btn-outline" disabled={busy} onClick={() => run(() => q(`update crm.customer_feedback set status = 'Resolved', resolved_at = now() where id = $1`, [r.id]), 'Marked resolved')}>Resolve</button>}
        </div>))}</div>
      <button className="btn btn-sm btn-outline" onClick={() => setF({ kind: 'Complaint', subject: '', details: '', severity: 'Medium', category_id: categories[0]?.id })}><Plus size={14} />Record complaint or feedback</button>
      {f && <Modal title="Complaint / feedback" onClose={() => setF(null)} footer={<><button className="btn btn-outline" onClick={() => setF(null)}>Cancel</button><button className="btn btn-primary" disabled={!f.subject.trim() || busy} onClick={() => run(() => q(`insert into crm.customer_feedback(customer_id, category_id, kind, subject, details, severity, owner_id) values ($1,$2,$3,$4,$5,$6,$7)`, [customerId, f.category_id, f.kind, f.subject, f.details || null, f.severity, user.id]), 'Recorded').then(() => setF(null))}>Save</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Type"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{['Complaint', 'Feedback', 'Compliment'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Severity"><select className="input" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{['Low', 'Medium', 'High', 'Critical'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Product category" className="sm:col-span-2"><select className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Subject" required className="sm:col-span-2"><input className="input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label="Details" className="sm:col-span-2"><textarea className="input" value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></Field>
        </div></Modal>}
    </>
  )
}

const ALLOWED = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/csv', 'application/vnd.ms-excel']
export function Files360({ customerId, rows, entity = 'customer' }: { customerId: string; rows: any[]; entity?: string }) {
  const { user, toast } = useApp()
  const { run, busy } = useAction()
  const [docType, setDocType] = useState('Purchase order')
  const upload = async (file: File) => {
    if (!ALLOWED.includes(file.type)) return toast('Only PDF, images, Excel, Word and CSV files are allowed', 'error')
    if (file.size > 5 * 1024 * 1024) return toast('Files must be 5 MB or smaller', 'error')
    const bytes = new Uint8Array(await file.arrayBuffer())
    await run(() => tx(async (t) => {
      const [a] = await t.query(`insert into crm.attachments(entity, entity_id, file_name, mime_type, size_bytes, storage_key, doc_type, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [entity, customerId, file.name.slice(0, 200), file.type, file.size, `crm/${entity}/${customerId}/${file.name}`, docType, user.id])
      await t.query(`insert into crm.attachment_blobs(attachment_id, data) values ($1, $2)`, [a.id, bytes])
    }), 'File uploaded')
  }
  const download = async (r: any) => {
    const [b] = await q(`select data from crm.attachment_blobs where attachment_id = $1`, [r.id])
    if (b) await saveFile(r.file_name, new Blob([toBytes(b.data) as BlobPart], { type: r.mime_type }))
  }
  return (
    <>
      <div className="flex flex-wrap items-end gap-2 mb-4">
        <Field label="Document type"><select className="input !w-auto" value={docType} onChange={(e) => setDocType(e.target.value)}>{['Purchase order', 'Technical datasheet', 'Certificate', 'Drawing', 'Contract', 'Brochure', 'Other'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <label className={clsx('btn btn-outline', busy && 'opacity-50')}><FileUp size={15} />Upload file<input type="file" className="sr-only" disabled={busy} accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.csv" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
        <span className="text-[12px] faint">PDF, image, Excel, Word or CSV up to 5 MB. Type and size are checked by the database.</span>
      </div>
      {!rows.length ? <div className="muted text-[13px]">No documents yet.</div> : (
        <div className="rounded-xl border bd divide-y divide-[color:var(--border)]">{rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-[13px]"><Badge tone="slate">{r.doc_type}</Badge><span className="flex-1 font-semibold ink truncate">{r.file_name}</span><span className="muted">{(r.size_bytes / 1024).toFixed(0)} KB · {r.full_name} · {date(r.uploaded_at)}</span>
            <button className="btn btn-sm btn-outline" onClick={() => download(r)}><Download size={14} />Download</button>
            <button className="btn btn-ghost btn-sm !px-1.5" onClick={() => run(() => q(`delete from crm.attachments where id = $1`, [r.id]), 'File removed')} aria-label="Delete file"><Trash2 size={14} /></button></div>))}</div>)}
    </>
  )
}
