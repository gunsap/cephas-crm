import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Check, GitCompare, Package, Plus, X } from 'lucide-react'
import { q } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { inr, num } from '../lib/format'
import { Badge, Card, Drawer, Empty, Field, Kpi, PageHeader, SkeletonRows, shortCat } from '../components/ui'
import { Files360 } from './Accounts'

export default function Products() {
  const { categories, scopeCategories, route, openDrawer, can } = useApp()
  const [term, setTerm] = useState('')
  const [fam, setFam] = useState('all')
  const [cmp, setCmp] = useState<string[]>([])
  const d = useQuery(async () => ({
    products: await q(`select p.*, f.name as family, f.category_id,
        (select count(*) from crm.product_variants v where v.product_id = p.id)::int as variants,
        coalesce((select sum(i.amount * o.fx_rate) from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id where i.product_id = p.id and o.status <> 'Cancelled' and o.order_date >= crm.fy_start(current_date)), 0) as fy_revenue,
        (select count(*) from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where o.product_id = p.id and not s.is_won and not s.is_lost)::int as open_opps
      from crm.products p join crm.product_families f on f.id = p.family_id where ($1::uuid[] is null or f.category_id = any($1)) order by f.sort, p.model_code`, [scopeCategories]),
    families: await q(`select id, name, category_id from crm.product_families order by sort`),
    attrs: await q(`select * from crm.attribute_definitions order by sort`),
  }), [scopeCategories])
  useEffect(() => { if (route.id) openDrawer(<ProductDrawer id={route.id} />) }, [route.id])
  const list = useMemo(() => (d.data?.products || []).filter((p: any) => (fam === 'all' || p.family === fam) && (`${p.model_code} ${p.name} ${p.family} ${JSON.stringify(p.attributes)}`.toLowerCase().includes(term.toLowerCase()))), [d.data, term, fam])
  const fams = [...new Set((d.data?.products || []).map((p: any) => p.family))]
  return <>
    <PageHeader title="Product & technical catalogue" subtitle="Category-specific technical attributes, variants, certifications, MOQ and lead times. Admins add products and attributes without code changes."
      actions={<>{cmp.length >= 2 && <button className="btn btn-outline" onClick={() => openDrawer(<Compare ids={cmp} products={d.data!.products} attrs={d.data!.attrs} />)}><GitCompare size={15} />Compare {cmp.length}</button>}
        {can('admin.masters') && <button className="btn btn-primary" onClick={() => openDrawer(<ProductEditor families={d.data!.families} attrs={d.data!.attrs} />)}><Plus size={16} />New product</button>}</>} />
    <div className="card p-3 mb-4 flex flex-wrap gap-2 items-center">
      <input className="input !h-9 sm:!w-72" placeholder="Search model, name, thickness, material…" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search products" />
      <select className="input !h-9 !w-auto" value={fam} onChange={(e) => setFam(e.target.value)} aria-label="Family"><option value="all">All product families</option>{fams.map((f: any) => <option key={f}>{f}</option>)}</select>
      <span className="text-[12px] muted ml-auto">{list.length} products · tick up to 4 to compare</span>
    </div>
    {!d.data ? <SkeletonRows n={6} h={120} /> : !list.length ? <Card><Empty icon={<Package />} title="No products match" /></Card> : (
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((p: any) => {
          const cat = categories.find((c) => c.id === p.category_id)
          return (
            <div key={p.id} className="card p-4 rise hover:border-[color:var(--color-brand-400)] transition-colors cursor-pointer flex flex-col" style={{ borderTop: `3px solid ${cat?.color}` }} onClick={() => openDrawer(<ProductDrawer id={p.id} />)}>
              <div className="flex items-start justify-between gap-2">
                <div><div className="text-[12px] font-bold" style={{ color: cat?.color }}>{p.family}</div><div className="font-extrabold ink text-[16px]">{p.model_code}</div><div className="text-[13px] muted">{p.name}</div></div>
                <label className="flex items-center gap-1 text-[12px] muted" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="accent-[#b8481a]" checked={cmp.includes(p.id)} disabled={!cmp.includes(p.id) && cmp.length >= 4} onChange={(e) => setCmp(e.target.checked ? [...cmp, p.id] : cmp.filter((x) => x !== p.id))} />Compare</label>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">{Object.entries(p.attributes).filter(([k]) => !['packaging', 'standards', 'regulatory', 'drawing_ref'].includes(k)).slice(0, 5).map(([k, v]) => (
                <span key={k} className="chip bg-[color:var(--color-brand-50)] text-[color:var(--color-brand-800)] dark:bg-white/5 dark:text-[color:var(--color-brand-200)]">{Array.isArray(v) ? (v as any).join(' / ') : String(v)}</span>))}</div>
              <div className="mt-auto pt-3 grid grid-cols-3 gap-2 text-[12px] border-t bd mt-3">
                <div><div className="muted">List price</div><div className="font-bold ink">{inr(p.base_price, { compact: false })}/{p.uom}</div></div>
                <div><div className="muted">MOQ · lead</div><div className="font-bold ink">{num(p.moq)} · {p.lead_time_days} d</div></div>
                <div><div className="muted">FY revenue</div><div className="font-bold ink">{inr(p.fy_revenue)}</div></div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">{p.certifications.slice(0, 4).map((c: string) => <Badge key={c} tone="slate">{c}</Badge>)}{p.sample_available && <Badge tone="teal">Samples available</Badge>}{!p.is_active && <Badge tone="red">Inactive</Badge>}</div>
            </div>)
        })}
      </div>)}
  </>
}

function ProductDrawer({ id }: { id: string }) {
  const { openDrawer, categories, can } = useApp()
  const d = useQuery(async () => ({
    p: (await q(`select p.*, f.name as family, f.category_id from crm.products p join crm.product_families f on f.id = p.family_id where p.id = $1`, [id]))[0],
    variants: await q(`select * from crm.product_variants where product_id = $1 order by sku`, [id]),
    attrs: await q(`select a.* from crm.attribute_definitions a join crm.product_families f on f.category_id = a.category_id join crm.products p on p.family_id = f.id where p.id = $1 order by a.sort`, [id]),
    demand: await q(`select coalesce(nullif(i.variant_attrs->>'size',''), i.variant_attrs->>'size_mm', 'Standard') as v, sum(i.quantity) qty from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id where i.product_id = $1 and o.status <> 'Cancelled' group by 1 order by 2 desc`, [id]),
    customers: await q(`select c.legal_name, sum(i.amount * o.fx_rate) v from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id join crm.customers c on c.id = o.customer_id where i.product_id = $1 and o.status <> 'Cancelled' group by 1 order by 2 desc limit 5`, [id]),
    files: await q(`select a.id, a.file_name, a.mime_type, a.size_bytes, a.doc_type, a.uploaded_at, u.full_name from crm.attachments a left join crm.users u on u.id = a.uploaded_by where entity = 'product' and entity_id = $1`, [id]),
  }), [id])
  if (!d.data?.p) return <Drawer title="Product" onClose={() => openDrawer(null)}><SkeletonRows /></Drawer>
  const { p, variants, attrs, demand, customers, files } = d.data
  const cat = categories.find((c) => c.id === p.category_id)
  const maxQ = Math.max(1, ...demand.map((x: any) => Number(x.qty)))
  return (
    <Drawer title={`${p.model_code} — ${p.name}`} subtitle={<>{shortCat(cat?.name || '')} · {p.family}</>} onClose={() => openDrawer(null)} width={800}
      footer={can('admin.masters') && <button className="btn btn-primary" onClick={async () => { const fam = await q(`select id, name, category_id from crm.product_families order by sort`); const at = await q(`select * from crm.attribute_definitions order by sort`); openDrawer(<ProductEditor product={p} families={fam} attrs={at} />) }}>Edit product</button>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl surface-2 border bd text-[13px]">
        <div><div className="muted text-[12px]">List price</div><div className="font-bold ink">{inr(p.base_price, { compact: false })} / {p.uom}</div></div>
        <div><div className="muted text-[12px]">MOQ</div><div className="font-bold ink">{num(p.moq)} {p.uom}</div></div>
        <div><div className="muted text-[12px]">Manufacturing lead time</div><div className="font-bold ink">{p.lead_time_days} days</div></div>
        <div><div className="muted text-[12px]">Samples</div><div className="font-bold ink">{p.sample_available ? 'Available' : 'On request'}</div></div>
      </div>
      <h4 className="mt-5 mb-2 font-bold ink">Technical specification</h4>
      <table className="table"><tbody>{attrs.map((a: any) => p.attributes[a.key] != null && <tr key={a.id}><td className="muted w-48">{a.label}</td><td className="font-semibold ink">{Array.isArray(p.attributes[a.key]) ? p.attributes[a.key].join(', ') : String(p.attributes[a.key])}{a.unit ? ` ${a.unit}` : ''}</td></tr>)}
        <tr><td className="muted">Certifications</td><td className="font-semibold ink">{p.certifications.join(', ') || '—'}</td></tr>
        <tr><td className="muted">Intended application</td><td className="font-semibold ink">{p.applications || '—'}</td></tr>
        <tr><td className="muted">Customisation</td><td className="font-semibold ink">{p.customisable ? 'Customer-specific configuration available' : 'Standard product'}</td></tr></tbody></table>
      {variants.length > 0 && <><h4 className="mt-5 mb-2 font-bold ink">Variants ({variants.length})</h4><div className="flex flex-wrap gap-1.5">{variants.map((v: any) => <Badge key={v.id} tone="slate">{v.sku}</Badge>)}</div></>}
      <div className="grid sm:grid-cols-2 gap-6 mt-5">
        <div><h4 className="mb-2 font-bold ink">Size-wise demand (ordered units)</h4>{!demand.length ? <div className="muted text-[13px]">No orders yet.</div> : demand.map((x: any) => (
          <div key={x.v} className="mb-1.5"><div className="flex justify-between text-[12.5px]"><span className="ink font-semibold">{x.v}</span><span className="muted">{num(x.qty)}</span></div><div className="h-1.5 rounded-full bg-[color:var(--border)]"><div className="h-full rounded-full" style={{ width: `${(x.qty / maxQ) * 100}%`, background: cat?.color }} /></div></div>))}</div>
        <div><h4 className="mb-2 font-bold ink">Top customers</h4>{!customers.length ? <div className="muted text-[13px]">No orders yet.</div> : customers.map((c: any) => <div key={c.legal_name} className="flex justify-between text-[13px] border-b bd py-1.5"><span className="ink truncate">{c.legal_name}</span><b className="ink">{inr(c.v)}</b></div>)}</div>
      </div>
      <h4 className="mt-6 mb-2 font-bold ink">Datasheets, certificates, drawings and photographs</h4>
      <Files360 customerId={id} rows={files} entity="product" />
    </Drawer>
  )
}

function Compare({ ids, products, attrs }: { ids: string[]; products: any[]; attrs: any[] }) {
  const { openDrawer } = useApp()
  const ps = ids.map((i) => products.find((p) => p.id === i)).filter(Boolean)
  const keys = [...new Set(ps.flatMap((p: any) => Object.keys(p.attributes)))]
  const label = (k: string) => attrs.find((a) => a.key === k)?.label || k
  const show = (v: any) => (v == null ? '—' : Array.isArray(v) ? v.join(', ') : String(v))
  return (
    <Drawer title="Product comparison" onClose={() => openDrawer(null)} width={1000}>
      <div className="overflow-x-auto scroll-thin"><table className="table">
        <thead><tr><th /> {ps.map((p: any) => <th key={p.id}>{p.model_code}</th>)}</tr></thead>
        <tbody>
          <tr><td className="muted">Name</td>{ps.map((p: any) => <td key={p.id} className="font-semibold">{p.name}</td>)}</tr>
          <tr><td className="muted">Family</td>{ps.map((p: any) => <td key={p.id}>{p.family}</td>)}</tr>
          {keys.map((k) => { const vals = ps.map((p: any) => show(p.attributes[k])); const diff = new Set(vals).size > 1
            return <tr key={k}><td className="muted">{label(k)}</td>{vals.map((v, i) => <td key={i} className={clsx(diff && 'font-bold text-[color:var(--color-brand-700)] dark:text-[color:var(--color-brand-200)]')}>{v}</td>)}</tr> })}
          <tr><td className="muted">List price</td>{ps.map((p: any) => <td key={p.id}>{inr(p.base_price, { compact: false })}/{p.uom}</td>)}</tr>
          <tr><td className="muted">MOQ</td>{ps.map((p: any) => <td key={p.id}>{num(p.moq)}</td>)}</tr>
          <tr><td className="muted">Lead time</td>{ps.map((p: any) => <td key={p.id}>{p.lead_time_days} days</td>)}</tr>
          <tr><td className="muted">Certifications</td>{ps.map((p: any) => <td key={p.id}>{p.certifications.join(', ')}</td>)}</tr>
          <tr><td className="muted">Samples</td>{ps.map((p: any) => <td key={p.id}>{p.sample_available ? <Check size={15} className="text-emerald-600" /> : <X size={15} className="text-red-500" />}</td>)}</tr>
        </tbody></table></div>
    </Drawer>
  )
}

export function ProductEditor({ product, families, attrs }: { product?: any; families: any[]; attrs: any[] }) {
  const { openDrawer, categories } = useApp()
  const { run, busy } = useAction()
  const [f, setF] = useState<any>(product ? { ...product, certs: product.certifications.join(', ') } : { family_id: families[0]?.id, model_code: '', name: '', description: '', attributes: {}, certs: '', applications: '', base_price: 0, uom: 'pair', moq: 1000, lead_time_days: 30, sample_available: true, customisable: false, is_active: true })
  const fam = families.find((x) => x.id === f.family_id)
  const defs = attrs.filter((a) => a.category_id === fam?.category_id)
  const setA = (k: string, v: any) => setF({ ...f, attributes: { ...f.attributes, [k]: v } })
  const save = () => run(async () => {
    const vals = [f.family_id, f.model_code.trim(), f.name.trim(), f.description || null, JSON.stringify(f.attributes), f.certs.split(',').map((s: string) => s.trim()).filter(Boolean), f.applications || null, f.base_price, f.uom, f.moq, f.lead_time_days, f.sample_available, f.customisable, f.is_active]
    if (product) await q(`update crm.products set family_id=$2, model_code=$3, name=$4, description=$5, attributes=$6, certifications=$7, applications=$8, base_price=$9, uom=$10, moq=$11, lead_time_days=$12, sample_available=$13, customisable=$14, is_active=$15 where id=$1`, [product.id, ...vals])
    else await q(`insert into crm.products(family_id, model_code, name, description, attributes, certifications, applications, base_price, uom, moq, lead_time_days, sample_available, customisable, is_active) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, vals)
  }, product ? 'Product updated' : 'Product added to the catalogue').then((r) => r !== undefined && openDrawer(null))
  return (
    <Drawer title={product ? `Edit ${product.model_code}` : 'New product'} onClose={() => openDrawer(null)} width={760}
      footer={<><button className="btn btn-outline" onClick={() => openDrawer(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !f.model_code.trim() || !f.name.trim()} onClick={save}>Save</button></>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Product family" required><select className="input" value={f.family_id} onChange={(e) => setF({ ...f, family_id: e.target.value, attributes: {} })}>{categories.map((c) => <optgroup key={c.id} label={c.name}>{families.filter((x) => x.category_id === c.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</select></Field>
        <Field label="Model / SKU code" required><input className="input" value={f.model_code} onChange={(e) => setF({ ...f, model_code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Name" required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {defs.map((a) => (
          <Field key={a.id} label={`${a.label}${a.unit ? ` (${a.unit})` : ''}`}>
            {a.data_type === 'select' ? <select className="input" value={f.attributes[a.key] || ''} onChange={(e) => setA(a.key, e.target.value || undefined)}><option value="">—</option>{a.options.map((o: string) => <option key={o}>{o}</option>)}</select>
              : a.data_type === 'multiselect' ? <div className="flex flex-wrap gap-1.5">{a.options.map((o: string) => { const on = (f.attributes[a.key] || []).includes(o); return <button type="button" key={o} className={clsx('chip ring-1 ring-inset', on ? 'bg-[color:var(--color-brand-700)] text-white ring-transparent' : 'ring-[color:var(--border)] muted')} onClick={() => setA(a.key, on ? f.attributes[a.key].filter((x: string) => x !== o) : [...(f.attributes[a.key] || []), o])}>{o}</button> })}</div>
                : a.data_type === 'boolean' ? <select className="input" value={String(!!f.attributes[a.key])} onChange={(e) => setA(a.key, e.target.value === 'true')}><option value="false">No</option><option value="true">Yes</option></select>
                  : <input className="input" value={f.attributes[a.key] || ''} onChange={(e) => setA(a.key, e.target.value)} />}
          </Field>))}
        <Field label="Certifications (comma separated)" className="sm:col-span-2"><input className="input" value={f.certs} onChange={(e) => setF({ ...f, certs: e.target.value })} /></Field>
        <Field label="Applications" className="sm:col-span-2"><input className="input" value={f.applications || ''} onChange={(e) => setF({ ...f, applications: e.target.value })} /></Field>
        <Field label="List price (INR)"><input className="input" type="number" min={0} value={f.base_price} onChange={(e) => setF({ ...f, base_price: e.target.value })} /></Field>
        <Field label="Unit of measure"><input className="input" value={f.uom} onChange={(e) => setF({ ...f, uom: e.target.value })} /></Field>
        <Field label="MOQ"><input className="input" type="number" min={0} value={f.moq} onChange={(e) => setF({ ...f, moq: e.target.value })} /></Field>
        <Field label="Manufacturing lead time (days)"><input className="input" type="number" min={0} value={f.lead_time_days} onChange={(e) => setF({ ...f, lead_time_days: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-4 sm:col-span-2 text-[13px] font-semibold ink">
          {[['sample_available', 'Samples available'], ['customisable', 'Customisable'], ['is_active', 'Active']].map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" className="accent-[#b8481a]" checked={!!f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{l}</label>)}
        </div>
      </div>
    </Drawer>
  )
}
