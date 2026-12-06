// Quotation builder: multi-line, multi-currency, approval workflow, versions, PDF.
import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Copy, FileDown, GitBranch, Plus, Send, ShieldCheck, Trash2 } from 'lucide-react'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { one, q, tx } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { date, localISO, money, num } from '../lib/format'
import { saveFile } from '../lib/exporter'
import { Badge, Drawer, Field, SkeletonRows, Tabs } from './ui'
import { Combo, CURRENCIES, ReasonModal, Section, useCustomers, useLookups } from './forms'

const NEXT: Record<string, string[]> = {
  Draft: ['Internal Review'], 'Internal Review': ['Approval Pending', 'Draft'], 'Approval Pending': ['Approved', 'Draft'], Approved: ['Sent'],
  Sent: ['Negotiation', 'Accepted', 'Rejected', 'Expired'], Negotiation: ['Accepted', 'Rejected', 'Expired'],
}

export function QuotationEditor({ id, opp, onClose }: { id?: string; opp?: any; onClose: () => void }) {
  const appRef = useApp()
  const { user, can, categories, openDrawer } = appRef
  const lk = useLookups(); const cs = useCustomers()
  const { run, busy } = useAction()
  const [tab, setTab] = useState('details')
  const [reject, setReject] = useState(false)
  const [qid, setQid] = useState(id)
  const d = useQuery(async () => {
    if (!qid) return null
    const head = await one(`select qt.*, c.legal_name as customer, c.country, c.billing_address, ct.full_name as contact, u.full_name as owner_name, u.approval_limit_pct, ap.full_name as approver
      from crm.quotations qt join crm.customers c on c.id = qt.customer_id join crm.users u on u.id = qt.owner_id left join crm.customer_contacts ct on ct.id = qt.contact_id left join crm.users ap on ap.id = qt.approved_by where qt.id = $1`, [qid])
    const items = await q(`select * from crm.quotation_items where quotation_id = $1 order by line_no`, [qid])
    const versions = await q(`select id, version, status, total, quote_date from crm.quotations where number = $1 order by version desc`, [head?.number])
    const contacts = await q(`select id, full_name from crm.customer_contacts where customer_id = $1`, [head?.customer_id])
    return { head, items, versions, contacts }
  }, [qid])
  const [f, setF] = useState<any>(null)
  const [items, setItems] = useState<any[]>([])
  useEffect(() => {
    if (qid && d.data?.head) { setF({ ...d.data.head }); setItems(d.data.items.map((i: any) => ({ ...i }))) }
    else if (!qid && !f) {
      setF({ customer_id: opp?.customer_id || null, contact_id: opp?.contact_id || null, opportunity_id: opp?.id || null, category_id: opp?.category_id || categories[0]?.id, owner_id: user.id, currency: opp?.currency || 'INR',
        quote_date: localISO(), valid_until: localISO(new Date(Date.now() + 30 * 864e5)), discount_pct: 0, tax_pct: 18, freight: 0, packaging: 0, payment_terms: '45 days from invoice', delivery_terms: 'Door delivery', incoterms: '', lead_time: '4 weeks from PO', special_conditions: '', status: 'Draft' })
      setItems(opp?.product_id ? [{ product_id: opp.product_id, description: `${opp.model_code || ''} ${opp.product_name || ''}`.trim(), specification: '', quantity: opp.quantity, uom: 'pair', unit_price: opp.unit_price, discount_pct: 0 }] : [])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.data])
  if (!f || !lk.data || !cs.data) return <Drawer title="Quotation" onClose={onClose} width={980}><SkeletonRows n={10} /></Drawer>
  const editable = ['Draft', 'Internal Review', 'Approval Pending'].includes(f.status) && can('quotations.manage') && (f.owner_id === user.id || can('records.reassign'))
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const sub = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unit_price || 0) * (1 - Number(i.discount_pct || 0) / 100), 0)
  const total = Math.round((sub * (1 - Number(f.discount_pct || 0) / 100) + Number(f.freight || 0) + Number(f.packaging || 0)) * (1 + Number(f.tax_pct || 0) / 100) * 100) / 100
  const maxDisc = Math.max(Number(f.discount_pct || 0), ...items.map((i) => Number(i.discount_pct || 0)))
  const limit = d.data?.head?.approval_limit_pct ?? 7.5
  const needsApproval = maxDisc > limit
  const products = lk.data.products.filter((p: any) => p.category_id === f.category_id)

  const save = async (andStatus?: string) => {
    if (!f.customer_id) { alertErr('Choose a customer'); return }
    if (!items.length) { alertErr('Add at least one line item'); return }
    if (items.some((i) => !(Number(i.quantity) > 0) || i.unit_price === '' || !i.description)) { alertErr('Every line needs a description, a quantity above zero and a unit price'); return }
    const cols = ['customer_id', 'contact_id', 'opportunity_id', 'category_id', 'owner_id', 'currency', 'quote_date', 'valid_until', 'discount_pct', 'tax_pct', 'freight', 'packaging', 'payment_terms', 'delivery_terms', 'incoterms', 'lead_time', 'special_conditions']
    const vals = cols.map((c) => (f[c] === '' ? null : f[c]))
    const newId = await run(() => tx(async (t) => {
      let id = qid
      if (id) await t.query(`update crm.quotations set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [id, ...vals])
      else id = (await t.query(`insert into crm.quotations(${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`, vals))[0].id
      await t.query(`delete from crm.quotation_items where quotation_id = $1`, [id])
      for (const [n, i] of items.entries())
        await t.query(`insert into crm.quotation_items(quotation_id, line_no, product_id, description, specification, quantity, uom, unit_price, discount_pct) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [id, n + 1, i.product_id || null, i.description, i.specification || null, i.quantity, i.uom || 'unit', i.unit_price, i.discount_pct || 0])
      await t.query(`update crm.quotations set discount_pct = discount_pct where id = $1`, [id])   // re-evaluate approval need after items
      if (andStatus) await t.query(`update crm.quotations set status = $2 where id = $1`, [id, andStatus])
      return id
    }), andStatus ? `Quotation moved to ${andStatus}` : 'Quotation saved')
    if (newId) { setQid(newId as string); d.reload() }
  }
  const alertErr = (m: string) => appRef.toast(m, 'error')
  const setStatus = (s: string) => (editable ? save(s) : run(() => q(`update crm.quotations set status = $2 where id = $1`, [qid, s]), `Quotation ${s.toLowerCase()}`).then(() => d.reload()))
  const revise = async () => { const n = await run(async () => (await one(`select crm.revise_quotation($1) as id`, [qid]))!.id, 'New revision created'); if (n) setQid(n) }
  const pdf = async () => { await exportQuotePdf(d.data!.head, d.data!.items); appRef.toast('PDF ready') }
  const emailText = d.data?.head ? emailBody(d.data.head) : ''
  const actions = qid && d.data?.head ? (NEXT[f.status] || []).filter((s) => s !== 'Approved' || can('quotations.approve')) : []

  return (
    <Drawer width={1000} onClose={onClose} title={qid ? `${f.number} · v${f.version}` : 'New quotation'} badge={qid && <Badge>{f.status}</Badge>}
      subtitle={qid ? <>{d.data?.head?.customer} · prepared by {d.data?.head?.owner_name}{f.approver ? ` · approved by ${f.approver}` : ''}</> : 'Quotation numbers follow the financial year and are assigned automatically.'}
      footer={<>
        {qid && <button className="btn btn-outline mr-auto" onClick={pdf}><FileDown size={15} />PDF</button>}
        {qid && f.is_latest && ['Sent', 'Negotiation', 'Rejected', 'Expired', 'Approved'].includes(f.status) && can('quotations.manage') && <button className="btn btn-outline" onClick={revise} disabled={busy}><GitBranch size={15} />Revise</button>}
        {editable && <button className="btn btn-outline" disabled={busy} onClick={() => save()}>Save draft</button>}
        {actions.map((s) => s === 'Rejected' ? <button key={s} className="btn btn-outline text-red-600" onClick={() => setReject(true)}>Rejected</button>
          : <button key={s} className={clsx('btn', ['Sent', 'Approved', 'Accepted'].includes(s) ? 'btn-primary' : 'btn-outline')} disabled={busy || (s === 'Sent' && f.needs_approval && !f.approved_at)} onClick={() => setStatus(s)}>
            {s === 'Sent' ? <Send size={15} /> : s === 'Approved' ? <ShieldCheck size={15} /> : null}{s === 'Approval Pending' ? 'Submit for approval' : s === 'Internal Review' ? 'Send for review' : s === 'Draft' ? 'Back to draft' : `Mark ${s.toLowerCase()}`}</button>)}
        {!qid && <button className="btn btn-primary" disabled={busy} onClick={() => save()}>Create quotation</button>}
      </>}>
      {(needsApproval || f.needs_approval) && !f.approved_at && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30 p-3 text-[13px] text-amber-900 dark:text-amber-100 flex gap-2"><ShieldCheck size={16} className="shrink-0 mt-0.5" />
          <span>Discount of {maxDisc}% is above the {limit}% authority limit, or the value exceeds the approval threshold. A manager must approve before this quotation can be sent.</span></div>)}
      {qid && <Tabs value={tab} onChange={setTab} tabs={[{ key: 'details', label: 'Quotation' }, { key: 'versions', label: 'Versions', count: d.data?.versions.length }, { key: 'email', label: 'E-mail draft' }]} />}
      <div className={clsx(qid && 'pt-4')}>
        {tab === 'details' && <>
          <Section title="Customer" cols={3}>
            <Field label="Customer" required className="sm:col-span-2"><Combo value={f.customer_id} disabled={!editable || !!qid} onChange={async (v) => { set('customer_id', v); const c = cs.data!.find((x: any) => x.id === v); if (c) { set('currency', c.currency); set('tax_pct', c.country === 'India' ? 18 : 0) } }}
              options={cs.data.map((c: any) => ({ id: c.id, label: c.legal_name, sub: `${c.code} · ${c.country}` }))} /></Field>
            <Field label="Product category"><select className="input" value={f.category_id} disabled={!editable || !!qid} onChange={(e) => set('category_id', e.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Quotation date"><input className="input" type="date" value={f.quote_date} disabled={!editable} onChange={(e) => set('quote_date', e.target.value)} /></Field>
            <Field label="Valid until"><input className="input" type="date" value={f.valid_until} disabled={!editable} onChange={(e) => set('valid_until', e.target.value)} /></Field>
            <Field label="Currency"><select className="input" value={f.currency} disabled={!editable} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          </Section>
          <div className="mb-2 flex items-center justify-between"><span className="text-[12px] font-extrabold muted">Line items</span>
            {editable && <button className="btn btn-sm btn-outline" onClick={() => setItems([...items, { product_id: null, description: '', specification: '', quantity: 1000, uom: 'pair', unit_price: 0, discount_pct: 0 }])}><Plus size={14} />Add line</button>}</div>
          <div className="rounded-xl border bd overflow-x-auto scroll-thin mb-4">
            <table className="table min-w-[860px]">
              <thead><tr><th style={{ width: 34 }}>#</th><th>Product / description</th><th>Specification</th><th className="num" style={{ width: 100 }}>Qty</th><th style={{ width: 70 }}>UoM</th><th className="num" style={{ width: 110 }}>Unit price</th><th className="num" style={{ width: 76 }}>Disc %</th><th className="num" style={{ width: 120 }}>Amount</th>{editable && <th style={{ width: 40 }} />}</tr></thead>
              <tbody>
                {!items.length && <tr><td colSpan={9} className="text-center muted !py-6">No line items yet.</td></tr>}
                {items.map((it, i) => {
                  const upd = (k: string, v: any) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
                  return (
                    <tr key={i}>
                      <td className="muted">{i + 1}</td>
                      <td>{editable ? <div className="space-y-1.5"><select className="input !h-8 text-[12.5px]" value={it.product_id || ''} onChange={(e) => { const p = products.find((x: any) => x.id === e.target.value); setItems(items.map((x, j) => (j === i ? { ...x, product_id: e.target.value || null, description: p ? `${p.model_code} — ${p.name}` : x.description, uom: p?.uom || x.uom, unit_price: p ? (f.currency === 'INR' ? p.base_price : Math.round((p.base_price / 87) * 100) / 100) : x.unit_price, quantity: p ? Math.max(Number(x.quantity) || 0, p.moq) : x.quantity, specification: p ? Object.entries(p.attributes || {}).slice(0, 4).map(([a, v]) => `${a}: ${Array.isArray(v) ? (v as any).join('/') : v}`).join('; ') : x.specification } : x))) }}>
                        <option value="">Custom item…</option>{products.map((p: any) => <option key={p.id} value={p.id}>{p.model_code} — {p.name}</option>)}</select>
                        <input className="input !h-8 text-[12.5px]" placeholder="Description" value={it.description} onChange={(e) => upd('description', e.target.value)} /></div> : <span className="font-semibold">{it.description}</span>}</td>
                      <td>{editable ? <textarea className="input !min-h-[68px] text-[12px]" value={it.specification || ''} onChange={(e) => upd('specification', e.target.value)} /> : <span className="text-[12px] muted">{it.specification}</span>}</td>
                      <td className="num">{editable ? <input className="input !h-8 text-right" type="number" min={0} value={it.quantity} onChange={(e) => upd('quantity', e.target.value)} /> : num(it.quantity)}</td>
                      <td>{editable ? <input className="input !h-8" value={it.uom} onChange={(e) => upd('uom', e.target.value)} /> : it.uom}</td>
                      <td className="num">{editable ? <input className="input !h-8 text-right" type="number" min={0} step="0.0001" value={it.unit_price} onChange={(e) => upd('unit_price', e.target.value)} /> : money(it.unit_price, f.currency)}</td>
                      <td className="num">{editable ? <input className="input !h-8 text-right" type="number" min={0} max={100} value={it.discount_pct} onChange={(e) => upd('discount_pct', e.target.value)} /> : `${it.discount_pct}%`}</td>
                      <td className="num font-bold">{money(Number(it.quantity || 0) * Number(it.unit_price || 0) * (1 - Number(it.discount_pct || 0) / 100), f.currency)}</td>
                      {editable && <td><button className="btn btn-ghost btn-sm !px-1.5" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={14} /></button></td>}
                    </tr>)
                })}
              </tbody>
            </table>
          </div>
          <div className="grid lg:grid-cols-[1fr_340px] gap-6">
            <div className="grid sm:grid-cols-2 gap-4 content-start">
              <Field label="Payment terms"><input className="input" value={f.payment_terms || ''} disabled={!editable} onChange={(e) => set('payment_terms', e.target.value)} /></Field>
              <Field label="Delivery terms"><input className="input" value={f.delivery_terms || ''} disabled={!editable} onChange={(e) => set('delivery_terms', e.target.value)} /></Field>
              <Field label="Incoterms"><select className="input" value={f.incoterms || ''} disabled={!editable} onChange={(e) => set('incoterms', e.target.value)}>{['', 'EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DDP'].map((x) => <option key={x} value={x}>{x || 'Not applicable'}</option>)}</select></Field>
              <Field label="Delivery lead time"><input className="input" value={f.lead_time || ''} disabled={!editable} onChange={(e) => set('lead_time', e.target.value)} /></Field>
              <Field label="Special conditions" className="sm:col-span-2"><textarea className="input" value={f.special_conditions || ''} disabled={!editable} onChange={(e) => set('special_conditions', e.target.value)} /></Field>
            </div>
            <div className="rounded-xl surface-2 border bd p-4 space-y-2.5 text-[13px] h-fit">
              <Row l="Subtotal" v={money(sub, f.currency)} />
              <Row l={<span className="flex items-center gap-2">Discount <input className="input !h-7 !w-16 text-right" type="number" min={0} max={100} value={f.discount_pct} disabled={!editable} onChange={(e) => set('discount_pct', e.target.value)} />%</span>} v={`− ${money(sub * Number(f.discount_pct || 0) / 100, f.currency)}`} />
              <Row l={<span className="flex items-center gap-2">Freight <input className="input !h-7 !w-24 text-right" type="number" min={0} value={f.freight} disabled={!editable} onChange={(e) => set('freight', e.target.value)} /></span>} v={money(f.freight, f.currency)} />
              <Row l={<span className="flex items-center gap-2">Packaging <input className="input !h-7 !w-24 text-right" type="number" min={0} value={f.packaging} disabled={!editable} onChange={(e) => set('packaging', e.target.value)} /></span>} v={money(f.packaging, f.currency)} />
              <Row l={<span className="flex items-center gap-2">Tax <input className="input !h-7 !w-16 text-right" type="number" min={0} max={100} value={f.tax_pct} disabled={!editable} onChange={(e) => set('tax_pct', e.target.value)} />%</span>} v={money((sub * (1 - Number(f.discount_pct || 0) / 100) + Number(f.freight || 0) + Number(f.packaging || 0)) * Number(f.tax_pct || 0) / 100, f.currency)} />
              <div className="border-t bd pt-2.5"><Row l={<b className="ink">Total</b>} v={<b className="text-[18px] ink">{money(total, f.currency)}</b>} /></div>
            </div>
          </div>
        </>}
        {tab === 'versions' && d.data && (
          <div className="rounded-xl border bd divide-y divide-[color:var(--border)]">
            {d.data.versions.map((v: any) => (
              <button key={v.id} onClick={() => { setQid(v.id); setTab('details') }} className={clsx('w-full flex items-center gap-4 px-4 py-3 text-left text-[13px] hover:bg-[color:var(--color-brand-50)]/60 dark:hover:bg-white/5', v.id === qid && 'bg-[color:var(--color-brand-50)] dark:bg-white/5')}>
                <b className="ink w-14">v{v.version}</b><span className="muted flex-1">{date(v.quote_date)}</span><span className="font-bold ink">{money(v.total, f.currency)}</span><Badge>{v.status}</Badge>
              </button>))}
          </div>)}
        {tab === 'email' && (
          <div>
            <p className="text-[13px] muted mb-2">Ready-to-send e-mail. Copy it into your mail client and attach the PDF. (E-mail sending connects through the integration layer when configured.)</p>
            <textarea className="input !min-h-[280px] font-[inherit] text-[13px]" readOnly value={emailText} />
            <button className="btn btn-outline mt-2" onClick={async () => { try { await navigator.clipboard.writeText(emailText); appRef.toast('E-mail text copied') } catch { appRef.toast('Copy is blocked here; select the text and copy it', 'info') } }}><Copy size={15} />Copy e-mail</button>
          </div>)}
      </div>
      {reject && <ReasonModal title="Quotation rejected" label="Rejection reason" options={['Price higher than competitor', 'Lead time not acceptable', 'Project put on hold', 'Specification mismatch', 'Customer chose incumbent']} onClose={() => setReject(false)}
        onSave={(r) => run(() => q(`update crm.quotations set status = 'Rejected', rejection_reason = $2 where id = $1`, [qid, r]), 'Quotation marked rejected').then(() => { setReject(false); d.reload() })} />}
    </Drawer>
  )
}
const Row = ({ l, v }: { l: any; v: any }) => <div className="flex items-center justify-between gap-3"><span className="muted">{l}</span><span className="tabular-nums ink">{v}</span></div>

function emailBody(h: any) {
  return `Subject: Quotation ${h.number} (rev ${h.version}) — ${h.customer}

Dear ${h.contact || 'Sir / Madam'},

Thank you for your enquiry. Please find attached our quotation ${h.number}, revision ${h.version}, dated ${date(h.quote_date)}.

Quotation total: ${money(h.total, h.currency)}
Payment terms: ${h.payment_terms || '—'}
Delivery: ${h.delivery_terms || '—'}${h.incoterms ? ` (${h.incoterms})` : ''}
Lead time: ${h.lead_time || '—'}
Valid until: ${date(h.valid_until)}

We would be glad to arrange samples or a technical discussion if helpful.

Best regards,
${h.owner_name}
Cephas Group`
}

export async function exportQuotePdf(h: any, items: any[]) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  doc.setFillColor(26, 58, 138); doc.rect(0, 0, W, 78, 'F')
  doc.setTextColor(255); doc.setFontSize(18); doc.text('QUOTATION', 36, 40)
  doc.setFontSize(9); doc.text(`${h.number}  ·  Revision ${h.version}`, 36, 58)
  doc.setFontSize(12); doc.text('Cephas Group', W - 36, 40, { align: 'right' }); doc.setFontSize(8.5); doc.text('Chennai · Virudhunagar, India', W - 36, 56, { align: 'right' })
  doc.setTextColor(30); doc.setFontSize(9.5)
  doc.text('To', 36, 104); doc.setFont('helvetica', 'bold'); doc.text(h.customer, 36, 118); doc.setFont('helvetica', 'normal')
  if (h.contact) doc.text(`Attn: ${h.contact}`, 36, 132)
  if (h.billing_address) doc.text(doc.splitTextToSize(h.billing_address, 250), 36, 146)
  const meta = [['Date', date(h.quote_date)], ['Valid until', date(h.valid_until)], ['Currency', h.currency], ['Prepared by', h.owner_name]]
  meta.forEach(([k, v], i) => { doc.text(k, W - 220, 104 + i * 15); doc.text(String(v), W - 36, 104 + i * 15, { align: 'right' }) })
  autoTable(doc, {
    startY: 180, head: [['#', 'Description', 'Specification', 'Qty', 'Unit price', 'Disc', 'Amount']],
    body: items.map((i: any) => [i.line_no, i.description, i.specification || '', `${Number(i.quantity).toLocaleString('en-IN')} ${i.uom}`, Number(i.unit_price).toFixed(2), `${i.discount_pct}%`, Number(i.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })]),
    styles: { fontSize: 8.5, cellPadding: 5 }, headStyles: { fillColor: [6, 50, 59] }, columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 2: { cellWidth: 150 } },
  })
  let y = (doc as any).lastAutoTable.finalY + 18
  const sub = Number(h.subtotal), disc = sub * Number(h.discount_pct) / 100, taxable = sub - disc + Number(h.freight) + Number(h.packaging)
  ;[['Subtotal', sub], [`Discount (${h.discount_pct}%)`, -disc], ['Freight', Number(h.freight)], ['Packaging', Number(h.packaging)], [`Tax (${h.tax_pct}%)`, taxable * Number(h.tax_pct) / 100]].forEach(([k, v]) => {
    doc.text(String(k), W - 220, y); doc.text(Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2 }), W - 36, y, { align: 'right' }); y += 14 })
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`Total ${h.currency}`, W - 220, y + 6); doc.text(Number(h.total).toLocaleString('en-IN', { minimumFractionDigits: 2 }), W - 36, y + 6, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); y += 34
  ;[['Payment terms', h.payment_terms], ['Delivery terms', `${h.delivery_terms || ''}${h.incoterms ? ` (${h.incoterms})` : ''}`], ['Lead time', h.lead_time], ['Special conditions', h.special_conditions]].forEach(([k, v]) => {
    if (!v) return; doc.setFont('helvetica', 'bold'); doc.text(String(k), 36, y); doc.setFont('helvetica', 'normal'); const lines = doc.splitTextToSize(String(v), W - 180); doc.text(lines, 140, y); y += 14 * lines.length + 2 })
  doc.setFontSize(7.5); doc.setTextColor(120); doc.text('Generated by Cephas Group CRM. Sample data — not a commercial offer.', 36, doc.internal.pageSize.getHeight() - 24)
  await saveFile(`${h.number.replace(/\//g, '-')}_v${h.version}.pdf`, doc.output('blob'))
}
