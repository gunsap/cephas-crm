import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { ArrowRight, Plus, Trash2 } from 'lucide-react'
import { one, q, tx } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { date, inr, localISO, money, num } from '../lib/format'
import { Avatar, Badge, CatChip, Drawer, Field, SkeletonRows, UserCell } from './ui'
import { Combo, CURRENCIES, Section, useCustomers, useLookups } from './forms'

export const ORDER_FLOW = ['PO Received', 'Order Confirmation', 'Production Coordination', 'Ready for Dispatch', 'Dispatched', 'Delivered', 'Closed']

export function OrderForm({ onClose, opp }: { onClose: () => void; opp?: any }) {
  const { user, categories, can } = useApp()
  const lk = useLookups(); const cs = useCustomers()
  const { run, busy } = useAction()
  const wonQuote = useQuery(() => (opp ? one(`select id from crm.quotations where opportunity_id = $1 and status = 'Accepted' order by version desc limit 1`, [opp.id]) : Promise.resolve(null)), [opp?.id])
  const [f, setF] = useState<any>({ customer_po: '', customer_id: opp?.customer_id || null, opportunity_id: opp?.id || null, category_id: opp?.category_id || categories[0]?.id, owner_id: opp?.owner_id || user.id,
    order_date: localISO(), expected_delivery: localISO(new Date(Date.now() + 35 * 864e5)), currency: opp?.currency || 'INR', payment_terms: '45 days', delivery_terms: 'Ex-works', status: 'PO Received' })
  const [items, setItems] = useState<any[]>(opp?.product_id ? [{ product_id: opp.product_id, quantity: opp.quantity, unit_price: opp.unit_price }] : [{ product_id: null, quantity: 1000, unit_price: 0 }])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (!opp && f.customer_id && cs.data) { const c = cs.data.find((x: any) => x.id === f.customer_id); if (c) setF((o: any) => ({ ...o, currency: c.currency })) } }, [f.customer_id])
  if (!lk.data || !cs.data) return <Drawer title="Sales order" onClose={onClose}><SkeletonRows /></Drawer>
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const prods = lk.data.products.filter((p: any) => p.category_id === f.category_id)
  const total = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unit_price || 0), 0)
  const save = async () => {
    if (!f.customer_po.trim()) return setErr('Enter the customer PO number')
    if (!f.customer_id) return setErr('Choose a customer')
    if (!items.length || items.some((i) => !i.product_id || !(Number(i.quantity) > 0))) return setErr('Each line needs a product and a quantity above zero')
    const ok = await run(() => tx(async (t) => {
      const [o] = await t.query(`insert into crm.sales_orders(customer_po, customer_id, opportunity_id, quotation_id, category_id, owner_id, order_date, expected_delivery, currency, payment_terms, delivery_terms, status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
        [f.customer_po.trim(), f.customer_id, f.opportunity_id, wonQuote.data?.id || null, f.category_id, f.owner_id, f.order_date, f.expected_delivery || null, f.currency, f.payment_terms, f.delivery_terms, f.status])
      for (const i of items) await t.query(`insert into crm.sales_order_items(order_id, product_id, quantity, unit_price) values ($1,$2,$3,$4)`, [o.id, i.product_id, i.quantity, i.unit_price])
      return o.id
    }), 'Sales order recorded — revenue credited by the deal\'s credit split')
    if (ok) onClose()
  }
  return (
    <Drawer title="Record sales order" subtitle="Captures the confirmed PO. Dispatch, invoice and collection stay in the ERP and sync back by reference." onClose={onClose} width={820}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>Save order</button></>}>
      {err && <div className="mb-4 rounded-lg bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300 text-[13px] px-3 py-2">{err}</div>}
      <Section title="Order" cols={3}>
        <Field label="Customer PO number" required><input className="input" value={f.customer_po} onChange={(e) => set('customer_po', e.target.value)} /></Field>
        <Field label="Customer" required className="sm:col-span-2"><Combo value={f.customer_id} disabled={!!opp} onChange={(v) => set('customer_id', v)} options={cs.data.map((c: any) => ({ id: c.id, label: c.legal_name, sub: c.code }))} /></Field>
        <Field label="Product category"><select className="input" value={f.category_id} disabled={!!opp} onChange={(e) => set('category_id', e.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Order date"><input className="input" type="date" value={f.order_date} onChange={(e) => set('order_date', e.target.value)} /></Field>
        <Field label="Expected delivery"><input className="input" type="date" value={f.expected_delivery} onChange={(e) => set('expected_delivery', e.target.value)} /></Field>
        <Field label="Currency" hint="Converted to INR at the rate on the order date"><select className="input" value={f.currency} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Payment terms"><input className="input" value={f.payment_terms} onChange={(e) => set('payment_terms', e.target.value)} /></Field>
        <Field label="Delivery terms"><input className="input" value={f.delivery_terms} onChange={(e) => set('delivery_terms', e.target.value)} /></Field>
      </Section>
      <div className="mb-2 flex items-center justify-between"><span className="text-[12px] font-extrabold muted">Items</span><button className="btn btn-sm btn-outline" onClick={() => setItems([...items, { product_id: null, quantity: 1000, unit_price: 0 }])}><Plus size={14} />Add item</button></div>
      <div className="space-y-2">
        {items.map((it, i) => {
          const upd = (k: string, v: any) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
          return (
            <div key={i} className="grid grid-cols-[1fr_110px_120px_120px_32px] gap-2 items-center">
              <select className="input" value={it.product_id || ''} onChange={(e) => { const p = prods.find((x: any) => x.id === e.target.value); setItems(items.map((x, j) => (j === i ? { ...x, product_id: e.target.value, unit_price: p ? (f.currency === 'INR' ? p.base_price : Math.round(p.base_price / 87 * 100) / 100) : x.unit_price } : x))) }}>
                <option value="">Choose product…</option>{prods.map((p: any) => <option key={p.id} value={p.id}>{p.model_code} — {p.name}</option>)}</select>
              <input className="input text-right" type="number" min={0} value={it.quantity} onChange={(e) => upd('quantity', e.target.value)} aria-label="Quantity" />
              <input className="input text-right" type="number" min={0} step="0.0001" value={it.unit_price} onChange={(e) => upd('unit_price', e.target.value)} aria-label="Unit price" />
              <div className="text-right font-bold ink tabular-nums">{money(Number(it.quantity || 0) * Number(it.unit_price || 0), f.currency)}</div>
              <button className="btn btn-ghost btn-sm !px-1.5" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 size={14} /></button>
            </div>)
        })}
      </div>
      <div className="mt-4 text-right text-[15px] ink">Order value <b className="text-[18px]">{money(total, f.currency)}</b></div>
    </Drawer>
  )
}

export function OrderDrawer({ id }: { id: string }) {
  const { openDrawer, go, can } = useApp()
  const close = () => openDrawer(null)
  const { run, busy } = useAction()
  const d = useQuery(async () => ({
    o: await one(`select o.*, c.legal_name as customer, c.country, op.title as opp_title, op.code as opp_code from crm.sales_orders o join crm.customers c on c.id = o.customer_id left join crm.opportunities op on op.id = o.opportunity_id where o.id = $1`, [id]),
    items: await q(`select i.*, p.model_code, p.name, p.uom from crm.sales_order_items i join crm.products p on p.id = i.product_id where order_id = $1`, [id]),
    credits: await q(`select c.*, u.full_name, u.avatar_color from crm.order_credits c join crm.users u on u.id = c.user_id where order_id = $1 order by share_pct desc`, [id]),
  }), [id])
  const [erp, setErp] = useState('')
  useEffect(() => { if (d.data?.o) setErp(d.data.o.erp_reference || '') }, [d.data])
  if (!d.data?.o) return <Drawer title="Order" onClose={close}><SkeletonRows /></Drawer>
  const { o, items, credits } = d.data
  const idx = ORDER_FLOW.indexOf(o.status)
  const next = idx >= 0 && idx < ORDER_FLOW.length - 1 ? ORDER_FLOW[idx + 1] : null
  const canEdit = can('orders.manage') && o.status !== 'Cancelled' && o.status !== 'Closed'
  return (
    <Drawer title={`${o.code} · PO ${o.customer_po}`} subtitle={<><button className="font-semibold text-[color:var(--color-brand-600)] hover:underline" onClick={() => go({ page: 'account', id: o.customer_id })}>{o.customer}</button> · <CatChip id={o.category_id} /></>} badge={<Badge>{o.status}</Badge>} onClose={close} width={760}
      footer={canEdit && <>
        <button className="btn btn-outline text-red-600 mr-auto" disabled={busy} onClick={() => run(() => q(`update crm.sales_orders set status = 'Cancelled' where id = $1`, [id]), 'Order cancelled — revenue removed from dashboards')}>Cancel order</button>
        <button className="btn btn-outline" disabled={busy} onClick={() => run(() => q(`update crm.sales_orders set erp_reference = $2 where id = $1`, [id, erp || null]), 'ERP reference saved')}>Save ERP ref</button>
        {next && <button className="btn btn-primary" disabled={busy} onClick={() => run(() => q(`update crm.sales_orders set status = $2 where id = $1`, [id, next]), `Order moved to ${next}`)}>Move to {next}<ArrowRight size={15} /></button>}
      </>}>
      <div className="flex items-center gap-1 overflow-x-auto scroll-thin pb-2">
        {ORDER_FLOW.map((st, i) => (<div key={st} className="flex items-center gap-1 shrink-0">
          <span className={clsx('chip', i < idx ? 'bg-[color:var(--color-brand-100)] text-[color:var(--color-brand-800)] dark:bg-[color:var(--color-brand-800)] dark:text-white' : i === idx ? 'bg-[color:var(--color-brand-700)] text-white' : 'surface-2 muted')}>{st}</span>
          {i < ORDER_FLOW.length - 1 && <ArrowRight size={12} className="faint" />}</div>))}
      </div>
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl surface-2 border bd text-[13px]">
        <div><div className="muted text-[12px] font-semibold">Order value</div><div className="font-extrabold ink text-[16px]">{money(o.total, o.currency, true)}</div>{o.currency !== 'INR' && <div className="faint text-[12px]">{inr(o.total_inr)} at {o.fx_rate}</div>}</div>
        <div><div className="muted text-[12px] font-semibold">Order date</div><div className="font-bold ink">{date(o.order_date)}</div></div>
        <div><div className="muted text-[12px] font-semibold">Expected delivery</div><div className="font-bold ink">{date(o.expected_delivery)}</div></div>
        <div><div className="muted text-[12px] font-semibold">Responsible</div><UserCell id={o.owner_id} /></div>
      </div>
      <table className="table mt-5"><thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
        <tbody>{items.map((i: any) => <tr key={i.id}><td><b>{i.model_code}</b> <span className="muted">{i.name}</span></td><td className="num">{num(i.quantity)} {i.uom}</td><td className="num">{money(i.unit_price, o.currency)}</td><td className="num font-bold">{money(i.amount, o.currency)}</td></tr>)}</tbody></table>
      <h4 className="mt-6 mb-2 font-bold ink">Revenue credit</h4>
      <div className="space-y-2">{credits.map((c: any) => <div key={c.user_id} className="flex items-center gap-3 text-[13px]"><Avatar name={c.full_name} color={c.avatar_color} size={24} /><span className="flex-1 ink font-semibold">{c.full_name}</span><span className="muted">{c.share_pct}%</span><b className="ink w-28 text-right">{inr(o.total_inr * c.share_pct / 100)}</b></div>)}</div>
      <div className="mt-6 grid sm:grid-cols-2 gap-4">
        <Field label="ERP sales-order reference" hint="Links this PO to TallyPrime / ERP for dispatch, invoice and collection"><input className="input" value={erp} disabled={!canEdit} onChange={(e) => setErp(e.target.value)} /></Field>
        {o.opportunity_id && <Field label="Source opportunity"><div className="input flex items-center">{o.opp_code} · {o.opp_title}</div></Field>}
      </div>
    </Drawer>
  )
}
