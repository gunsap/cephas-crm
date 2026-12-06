import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { AlertTriangle, ArrowRight, Check, CheckCircle2, ChevronDown, Clock, ExternalLink, Phone, Plus, Shuffle, Trash2, UserPlus, XCircle } from 'lucide-react'
import { one, q, tx } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { ago, date, dateTime, inr, localISO, money, num } from '../lib/format'
import { Avatar, Badge, CatChip, Drawer, Empty, Field, Modal, SkeletonRows, Stat, Tabs, UserCell, useConfirm } from './ui'

export const CUSTOMER_TYPES = ['OEM Customer', 'Distributor', 'Dealer', 'Importer', 'Export Customer', 'Hospital / Healthcare Institution', 'Industrial Customer', 'Pharmaceutical Company', 'Chemical Industry', 'Automotive Industry', 'Electronics Manufacturer', 'Government / Institutional Buyer', 'Contract Manufacturing Customer', 'Private Label Customer']
export const ACTIVITY_TYPES = ['Phone Call', 'Email', 'WhatsApp', 'Customer Visit', 'Online Meeting', 'Product Presentation', 'Technical Discussion', 'Sample Follow-up', 'Quotation Follow-up', 'Negotiation', 'Exhibition Meeting']
export const LEAD_STATUSES = ['New', 'Assigned', 'Contacted', 'Engaged', 'Qualified', 'Nurturing', 'Converted', 'Disqualified']
export const COUNTRIES = ['India', 'United States', 'United Kingdom', 'Germany', 'Netherlands', 'France', 'Italy', 'Spain', 'United Arab Emirates', 'Saudi Arabia', 'Qatar', 'Oman', 'Australia', 'Singapore', 'Malaysia', 'South Africa', 'Kenya', 'Nigeria', 'Sri Lanka', 'Bangladesh', 'Japan', 'Canada', 'Brazil', 'Mexico']
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'AUD', 'SGD', 'JPY']

export function useLookups() {
  return useQuery(async () => {
    const [sources, stages, products, campaigns, competitors] = await Promise.all([
      q(`select id, name from crm.lead_sources order by sort`),
      q(`select id, name, seq, probability, is_won, is_lost, category_id from crm.opportunity_stages order by seq`),
      q(`select p.id, p.model_code, p.name, p.attributes, p.base_price, p.uom, p.moq, p.lead_time_days, p.sample_available, f.name as family, f.category_id
           from crm.products p join crm.product_families f on f.id = p.family_id where p.is_active order by f.sort, p.model_code`),
      q(`select id, name, category_id from crm.campaigns order by start_date desc`),
      q(`select id, name from crm.competitors order by name`),
    ])
    return { sources, stages, products, campaigns, competitors }
  }, [])
}
export const stagesFor = (stages: any[], categoryId: string) => { const own = stages.filter((s) => s.category_id === categoryId); return own.length ? own : stages.filter((s) => !s.category_id) }

// ---------------------------------------------------------------- shared inputs
export function Combo({ value, onChange, options, placeholder, invalid, disabled }: { value: string | null; onChange: (v: string, o: any) => void; options: { id: string; label: string; sub?: string }[]; placeholder?: string; invalid?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [t, setT] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [])
  const cur = options.find((o) => o.id === value)
  const list = useMemo(() => options.filter((o) => (o.label + ' ' + (o.sub || '')).toLowerCase().includes(t.toLowerCase())).slice(0, 60), [options, t])
  return (
    <div className="relative" ref={ref}>
      <button type="button" disabled={disabled} aria-invalid={invalid} className="input text-left flex items-center gap-2 disabled:opacity-60" onClick={() => setOpen(!open)}>
        <span className={clsx('flex-1 truncate', !cur && 'faint')}>{cur ? cur.label : placeholder || 'Select…'}</span><ChevronDown size={15} className="muted" />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full card !rounded-xl p-1.5 fade">
          <input autoFocus className="input !h-9 mb-1" placeholder="Type to search…" value={t} onChange={(e) => setT(e.target.value)} />
          <div className="max-h-60 overflow-y-auto scroll-thin">
            {!list.length && <div className="p-3 text-[13px] muted">No matches</div>}
            {list.map((o) => (
              <button type="button" key={o.id} className={clsx('w-full text-left px-2.5 py-2 rounded-lg hover:bg-[color:var(--color-brand-50)] dark:hover:bg-white/5', o.id === value && 'bg-[color:var(--color-brand-50)] dark:bg-white/5')}
                onClick={() => { onChange(o.id, o); setOpen(false); setT('') }}>
                <div className="text-[13px] font-semibold ink truncate">{o.label}</div>{o.sub && <div className="text-[12px] muted truncate">{o.sub}</div>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function useCustomers() {
  return useQuery(() => q(`select id, code, legal_name, country, currency, owner_id from crm.customers order by legal_name`), [])
}

export function ProductSelector({ categoryId, value, onChange, products }: { categoryId: string; value: string | null; onChange: (id: string | null, p: any) => void; products: any[] }) {
  const list = products.filter((p) => p.category_id === categoryId)
  const cur = products.find((p) => p.id === value)
  return (
    <div>
      <Combo value={value} onChange={(v, o) => onChange(v, products.find((p) => p.id === v))} placeholder="Choose a product / SKU"
        options={list.map((p) => ({ id: p.id, label: `${p.model_code} — ${p.name}`, sub: `${p.family} · MOQ ${num(p.moq)} ${p.uom} · ${p.lead_time_days} days` }))} />
      {cur && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {Object.entries(cur.attributes || {}).filter(([k]) => !['packaging', 'standards', 'regulatory'].includes(k)).slice(0, 6).map(([k, v]) => (
            <span key={k} className="chip bg-[color:var(--color-brand-50)] text-[color:var(--color-brand-800)] dark:bg-white/5 dark:text-[color:var(--color-brand-200)]">{k.replace('_', ' ')}: {Array.isArray(v) ? (v as any[]).join('/') : String(v)}</span>
          ))}
          <span className="chip bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300">List {inr(cur.base_price, { compact: false })}/{cur.uom}</span>
        </div>
      )}
    </div>
  )
}

function SellerSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { allUsers } = useApp()
  const sellers = allUsers.filter((u) => u.is_active && ['sales_exec', 'sales_manager'].includes(u.role_code))
  return <select className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{sellers.map((u) => <option key={u.id} value={u.id}>{u.full_name} — {u.title}</option>)}</select>
}
const defaultOwner = (user: any, can: (p: string) => boolean, execs: any[]) => (['sales_exec', 'sales_manager'].includes(user.role_code) ? user.id : execs[0]?.id)

// ---------------------------------------------------------------- Lead form
export function LeadForm({ onClose, id, onSaved }: { onClose: () => void; id?: string; onSaved?: (id: string) => void }) {
  const { user, can, categories, execs, filters, allUsers } = useApp()
  const canAuto = can('leads.distribute')
  const lk = useLookups()
  const { run, busy } = useAction()
  const existing = useQuery(() => (id ? one(`select * from crm.leads where id = $1`, [id]) : Promise.resolve(null)), [id])
  const [f, setF] = useState<any>(null)
  const [err, setErr] = useState<Record<string, string>>({})
  const [dups, setDups] = useState<any[]>([])
  useEffect(() => {
    if (id && existing.data) setF({ ...existing.data })
    else if (!id && !f) setF({ company_name: '', contact_person: '', designation: '', email: '', mobile: '', country: 'India', state: '', city: '', website: '', customer_type: 'Industrial Customer', industry: '',
      category_id: filters.categoryId !== 'all' ? filters.categoryId : categories[0]?.id, product_id: null, interested_products: '', est_quantity: '', est_value: '', currency: 'INR',
      source_id: null, campaign_id: null, owner_id: ['sales_exec', 'sales_manager'].includes(user.role_code) ? user.id : canAuto ? 'auto' : defaultOwner(user, can, execs), priority: 'Medium', expected_close: '', description: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data, categories.length])
  useEffect(() => {
    if (!f || (f.company_name || '').length < 3) { setDups([]); return }
    const h = setTimeout(async () => setDups(await q(`select * from crm.find_duplicates($1, $2, $3, $4)`, [f.company_name, f.email || null, f.mobile || null, id || null]).catch(() => [])), 350)
    return () => clearTimeout(h)
  }, [f?.company_name, f?.email, f?.mobile])
  if (!f || lk.loading) return <Drawer title={id ? 'Edit lead' : 'New lead'} onClose={onClose}><SkeletonRows n={8} /></Drawer>
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const validate = () => {
    const e: Record<string, string> = {}
    if (!f.company_name?.trim()) e.company_name = 'Company name is required'
    if (!f.contact_person?.trim()) e.contact_person = 'Contact person is required'
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = 'Enter a valid e-mail'
    if (!f.email && !f.mobile) e.mobile = 'Provide an e-mail or a mobile number'
    if (!f.source_id) e.source_id = 'Lead source is required'
    if (!f.category_id) e.category_id = 'Product category is required'
    if (!f.owner_id) e.owner_id = 'Assign a primary sales executive'
    setErr(e); return !Object.keys(e).length
  }
  const save = async () => {
    if (!validate()) return
    const cols = ['company_name', 'contact_person', 'designation', 'email', 'mobile', 'country', 'state', 'city', 'website', 'customer_type', 'industry', 'category_id', 'product_id', 'interested_products', 'est_quantity', 'est_value', 'currency', 'source_id', 'campaign_id', 'owner_id', 'priority', 'expected_close', 'description']
    const r = await run(async () => {
      const owner = f.owner_id === 'auto' ? (await one(`select crm.next_lead_owner() as id`))!.id : f.owner_id
      const vals = cols.map((c) => (c === 'owner_id' ? owner : f[c] === '' ? null : f[c]))
      if (id) { await q(`update crm.leads set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [id, ...vals]); return id }
      return (await one(`insert into crm.leads(${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`, vals))!.id
    }, id ? 'Lead updated' : 'Lead created and assigned')
    if (r) { onSaved?.(r); onClose() }
  }
  const sellerOk = can('records.reassign')
  return (
    <Drawer title={id ? `Edit ${f.code}` : 'New lead'} subtitle="Every lead has one primary sales executive. All executives can sell every product category." onClose={onClose} width={720}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : id ? 'Save changes' : 'Create lead'}</button></>}>
      {dups.length > 0 && (
        <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30 p-3.5">
          <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200 text-[13px]"><AlertTriangle size={15} />Possible duplicates already in the CRM</div>
          <ul className="mt-2 space-y-1 text-[12.5px] text-amber-900/90 dark:text-amber-100/80">
            {dups.slice(0, 5).map((d) => <li key={d.id}><b>{d.kind === 'customer' ? 'Customer' : 'Lead'} {d.code}</b> · {d.name} ({d.country}) · owner {d.owner_name} · {d.match_reason}</li>)}
          </ul>
        </div>
      )}
      <Section title="Company and contact">
        <Field label="Company name" required error={err.company_name} className="sm:col-span-2"><input className="input" value={f.company_name} onChange={(e) => set('company_name', e.target.value)} aria-invalid={!!err.company_name} /></Field>
        <Field label="Contact person" required error={err.contact_person}><input className="input" value={f.contact_person} onChange={(e) => set('contact_person', e.target.value)} aria-invalid={!!err.contact_person} /></Field>
        <Field label="Designation"><input className="input" value={f.designation || ''} onChange={(e) => set('designation', e.target.value)} /></Field>
        <Field label="E-mail" error={err.email}><input className="input" type="email" value={f.email || ''} onChange={(e) => set('email', e.target.value)} aria-invalid={!!err.email} /></Field>
        <Field label="Mobile number" error={err.mobile}><input className="input" value={f.mobile || ''} onChange={(e) => set('mobile', e.target.value)} /></Field>
        <Field label="Country" required><select className="input" value={f.country} onChange={(e) => { set('country', e.target.value); if (e.target.value !== 'India' && f.currency === 'INR') set('currency', 'USD') }}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="State / region"><input className="input" value={f.state || ''} onChange={(e) => set('state', e.target.value)} /></Field>
        <Field label="City"><input className="input" value={f.city || ''} onChange={(e) => set('city', e.target.value)} /></Field>
        <Field label="Website"><input className="input" value={f.website || ''} onChange={(e) => set('website', e.target.value)} placeholder="https://" /></Field>
        <Field label="Customer type"><select className="input" value={f.customer_type || ''} onChange={(e) => set('customer_type', e.target.value)}>{CUSTOMER_TYPES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Industry"><input className="input" value={f.industry || ''} onChange={(e) => set('industry', e.target.value)} placeholder="e.g. Chemicals, Hospitals" /></Field>
      </Section>
      <Section title="Requirement">
        <Field label="Product category" required error={err.category_id}><select className="input" value={f.category_id} onChange={(e) => { set('category_id', e.target.value); set('product_id', null) }}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Product / SKU"><ProductSelector categoryId={f.category_id} value={f.product_id} products={lk.data!.products} onChange={(v, p) => { set('product_id', v); if (p && !f.interested_products) set('interested_products', `${p.model_code} ${p.name}`) }} /></Field>
        <Field label="Interested products (free text)" className="sm:col-span-2"><input className="input" value={f.interested_products || ''} onChange={(e) => set('interested_products', e.target.value)} /></Field>
        <Field label="Estimated quantity"><input className="input" type="number" min={0} value={f.est_quantity ?? ''} onChange={(e) => set('est_quantity', e.target.value)} /></Field>
        <div className="grid grid-cols-[1fr_96px] gap-2">
          <Field label="Estimated value"><input className="input" type="number" min={0} value={f.est_value ?? ''} onChange={(e) => set('est_value', e.target.value)} /></Field>
          <Field label="Currency"><select className="input" value={f.currency} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        </div>
        <Field label="Enquiry description" className="sm:col-span-2"><textarea className="input" value={f.description || ''} onChange={(e) => set('description', e.target.value)} /></Field>
      </Section>
      <Section title="Source and ownership">
        <Field label="Lead source" required error={err.source_id}><select className="input" value={f.source_id || ''} onChange={(e) => set('source_id', e.target.value)} aria-invalid={!!err.source_id}><option value="">Select…</option>{lk.data!.sources.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Campaign"><select className="input" value={f.campaign_id || ''} onChange={(e) => set('campaign_id', e.target.value || null)}><option value="">None</option>{lk.data!.campaigns.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Primary sales executive" required error={err.owner_id} hint={!sellerOk && !canAuto && !id ? 'Leads you create are assigned to you.' : f.owner_id === 'auto' ? 'Assigned by the distribution rule (round-robin or load-balanced) when saved.' : undefined}>
          {canAuto && !id ? <select className="input" value={f.owner_id} onChange={(e) => set('owner_id', e.target.value)}><option value="auto">Auto-assign (distribution rule)</option>{allUsers.filter((u) => u.is_active && ['sales_exec', 'sales_manager'].includes(u.role_code)).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>
            : <SellerSelect value={f.owner_id} onChange={(v) => set('owner_id', v)} disabled={!sellerOk} />}</Field>
        <Field label="Priority"><select className="input" value={f.priority} onChange={(e) => set('priority', e.target.value)}>{['Low', 'Medium', 'High', 'Hot'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Expected closure date"><input className="input" type="date" value={f.expected_close || ''} onChange={(e) => set('expected_close', e.target.value)} /></Field>
      </Section>
    </Drawer>
  )
}

export function Section({ title, children, cols = 2 }: { title: string; children: ReactNode; cols?: number }) {
  return (
    <fieldset className="mb-6">
      <legend className="text-[12px] font-extrabold muted mb-3">{title}</legend>
      <div className={clsx('grid grid-cols-1 gap-4', cols === 2 && 'sm:grid-cols-2', cols === 3 && 'sm:grid-cols-3')}>{children}</div>
    </fieldset>
  )
}

// ---------------------------------------------------------------- Lead detail
export function LeadDrawer({ id }: { id: string }) {
  const { openDrawer, can, go, user } = useApp()
  const close = () => openDrawer(null)
  const { run, busy } = useAction()
  const [modal, setModal] = useState<null | 'convert' | 'disqualify' | 'assign'>(null)
  const d = useQuery(async () => {
    const lead = await one(`select l.*, s.name as source, c.name as campaign, u.full_name as owner_name, pc.name as category, p.model_code,
        extract(day from now() - l.created_at)::int as age_days from crm.leads l join crm.lead_sources s on s.id = l.source_id join crm.users u on u.id = l.owner_id
        join crm.product_categories pc on pc.id = l.category_id left join crm.campaigns c on c.id = l.campaign_id left join crm.products p on p.id = l.product_id where l.id = $1`, [id])
    const acts = await q(`select * from crm.activities where lead_id = $1 order by coalesce(completed_at, due_at) desc`, [id])
    return { lead, acts }
  }, [id])
  if (d.loading && !d.data) return <Drawer title="Lead" onClose={close}><SkeletonRows /></Drawer>
  const l = d.data?.lead
  if (!l) return <Drawer title="Lead" onClose={close}><Empty title="This lead is not available" text="It may have been removed, or it is not assigned to you." /></Drawer>
  const next: Record<string, string[]> = { New: ['Contacted'], Assigned: ['Contacted', 'Engaged', 'Nurturing'], Contacted: ['Engaged', 'Qualified', 'Nurturing'], Engaged: ['Qualified', 'Nurturing'], Qualified: ['Nurturing', 'Engaged'], Nurturing: ['Contacted', 'Engaged', 'Qualified'], Disqualified: can('records.reassign') ? ['Nurturing'] : [] }
  const move = (s: string) => run(() => q(`update crm.leads set status = $2 where id = $1`, [id, s]), `Lead moved to ${s}`)
  const closed = ['Converted'].includes(l.status)
  return (
    <Drawer title={l.company_name} badge={<><Badge>{l.status}</Badge>{l.is_sample && <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Sample</span>}</>}
      subtitle={<>{l.code} · {l.contact_person}{l.designation ? `, ${l.designation}` : ''} · {[l.city, l.country].filter(Boolean).join(', ')}</>} onClose={close} width={760}
      footer={!closed && <>
        {can('leads.edit') && <button className="btn btn-outline" onClick={() => openDrawer(<LeadForm id={id} onClose={() => openDrawer(<LeadDrawer id={id} />)} />)}>Edit</button>}
        {can('records.reassign') && <button className="btn btn-outline" onClick={() => setModal('assign')}><Shuffle size={15} />Reassign</button>}
        {l.status !== 'Disqualified' && <button className="btn btn-outline" onClick={() => setModal('disqualify')}><XCircle size={15} />Disqualify</button>}
        <button className="btn btn-outline" onClick={() => openDrawer(<ActivityForm onClose={() => openDrawer(<LeadDrawer id={id} />)} link={{ lead_id: id }} />)}><Phone size={15} />Log activity</button>
        {['Engaged', 'Qualified'].includes(l.status) && can('opportunities.manage') && <button className="btn btn-primary" onClick={() => setModal('convert')}><ArrowRight size={15} />Convert lead</button>}
      </>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl surface-2 border bd">
        <Stat label="Lead score" value={<span className="inline-flex items-center gap-2"><ScoreRing v={l.score} />{l.score}/100</span>} />
        <Stat label="Estimated value" value={money(l.est_value, l.currency, true)} sub={l.est_quantity ? `${num(l.est_quantity)} units` : undefined} />
        <Stat label="Lead age" value={`${l.age_days} days`} sub={`Created ${date(l.created_at)}`} />
        <Stat label="First response" value={l.first_contacted_at ? ago(l.first_contacted_at) : <span className="text-red-600">Not contacted</span>} />
      </div>
      {!closed && next[l.status]?.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2"><span className="text-[12px] font-bold muted mr-1">Move to</span>
          {next[l.status].map((s) => <button key={s} className="btn btn-sm btn-outline" disabled={busy} onClick={() => move(s)}>{s}</button>)}</div>
      )}
      {l.status === 'Converted' && (
        <div className="mt-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-3.5 text-[13px] flex items-center gap-3">
          <CheckCircle2 className="text-emerald-600" size={18} /><span className="flex-1 ink">Converted on {date(l.converted_at)}.</span>
          {l.customer_id && <button className="btn btn-sm btn-outline" onClick={() => go({ page: 'account', id: l.customer_id })}>Open account</button>}
          {l.opportunity_id && <button className="btn btn-sm btn-outline" onClick={() => openDrawer(<OpportunityDrawer id={l.opportunity_id} />)}>Open opportunity</button>}
        </div>
      )}
      {l.status === 'Disqualified' && <div className="mt-4 rounded-xl bg-slate-100 dark:bg-white/5 p-3.5 text-[13px] ink"><b>Disqualified:</b> {l.disqualify_reason}</div>}
      <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
        {[['Product category', <CatChip id={l.category_id} />], ['Product', l.model_code || '—'], ['Interested products', l.interested_products || '—'], ['Customer type', l.customer_type || '—'],
          ['Industry', l.industry || '—'], ['Lead source', l.source], ['Campaign', l.campaign || '—'], ['Primary executive', <UserCell id={l.owner_id} />], ['Priority', <Badge>{l.priority}</Badge>],
          ['Expected closure', date(l.expected_close)], ['E-mail', l.email || '—'], ['Mobile', l.mobile || '—']].map(([k, v]: any) => (
          <div key={k} className="flex justify-between gap-3 border-b bd pb-2"><dt className="muted">{k}</dt><dd className="ink font-semibold text-right">{v}</dd></div>))}
      </dl>
      {l.description && <p className="mt-4 text-[13px] ink surface-2 rounded-xl p-3 border bd">{l.description}</p>}
      <h4 className="mt-6 mb-2 font-bold ink">Activity timeline</h4>
      <Timeline items={d.data!.acts} />
      {modal === 'convert' && <ConvertLead lead={l} onClose={() => setModal(null)} />}
      {modal === 'disqualify' && <ReasonModal title="Disqualify lead" label="Reason" options={['Budget not available', 'Price expectation too low', 'Requirement below MOQ', 'Not a decision maker', 'Duplicate / already a customer contact', 'No response after 5 attempts', 'Competitor locked in']}
        onClose={() => setModal(null)} onSave={(r) => run(() => q(`update crm.leads set status = 'Disqualified', disqualify_reason = $2 where id = $1`, [id, r]), 'Lead disqualified').then(() => setModal(null))} />}
      {modal === 'assign' && <AssignModal current={l.owner_id} onClose={() => setModal(null)} onSave={(u) => run(() => q(`update crm.leads set owner_id = $2 where id = $1`, [id, u]), 'Lead reassigned and the executive notified').then(() => setModal(null))} />}
    </Drawer>
  )
}

export function ScoreRing({ v, size = 22 }: { v: number; size?: number }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r
  const col = v >= 70 ? '#059669' : v >= 45 ? '#0e7085' : v >= 25 ? '#d97706' : '#94a3b8'
  return <svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth="3" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="3" strokeDasharray={`${(v / 100) * c} ${c}`} strokeLinecap="round" /></svg>
}

export function ReasonModal({ title, label, options, onClose, onSave }: { title: string; label: string; options: string[]; onClose: () => void; onSave: (r: string) => void }) {
  const [r, setR] = useState(options[0]); const [other, setOther] = useState('')
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => onSave(r === 'Other' ? other : r)} disabled={r === 'Other' && !other.trim()}>Save</button></>}>
      <Field label={label} required><select className="input" value={r} onChange={(e) => setR(e.target.value)}>{[...options, 'Other'].map((o) => <option key={o}>{o}</option>)}</select></Field>
      {r === 'Other' && <textarea className="input mt-3" placeholder="Describe the reason" value={other} onChange={(e) => setOther(e.target.value)} />}
    </Modal>
  )
}
export function AssignModal({ current, onClose, onSave }: { current: string; onClose: () => void; onSave: (u: string) => void }) {
  const [u, setU] = useState(current)
  return (
    <Modal title="Reassign primary executive" onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={u === current} onClick={() => onSave(u)}>Reassign</button></>}>
      <Field label="New primary executive" hint="The new owner is notified. Sales credit moves with the primary share."><SellerSelect value={u} onChange={setU} /></Field>
    </Modal>
  )
}

function ConvertLead({ lead, onClose }: { lead: any; onClose: () => void }) {
  const { openDrawer, go } = useApp()
  const { run, busy } = useAction()
  const [match, setMatch] = useState<any[]>([])
  const [cust, setCust] = useState<string>('new')
  const [opp, setOpp] = useState(true)
  const [title, setTitle] = useState(`${lead.company_name} — ${lead.interested_products || 'Enquiry'}`)
  useEffect(() => { q(`select * from crm.find_duplicates($1, null, null, null) where kind = 'customer'`, [lead.company_name]).then(setMatch) }, [lead.company_name])
  const save = async () => {
    const r: any = await run(async () => (await one(`select crm.convert_lead($1, $2, $3, $4) as r`, [lead.id, cust === 'new' ? null : cust, opp, title]))!.r, 'Lead converted')
    if (r) { onClose(); if (r.opportunity_id) openDrawer(<OpportunityDrawer id={r.opportunity_id} />); else go({ page: 'account', id: r.customer_id }) }
  }
  return (
    <Modal title="Convert lead" width={560} onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Converting…' : 'Convert'}</button></>}>
      <p className="text-[13px] muted mb-4">Creates or links the account in the unified customer master, adds {lead.contact_person} as a contact and opens an opportunity in the {lead.category} pipeline.</p>
      <Field label="Account">
        <select className="input" value={cust} onChange={(e) => setCust(e.target.value)}>
          <option value="new">Create new account: {lead.company_name}</option>
          {match.map((m) => <option key={m.id} value={m.id}>Link to existing {m.code} — {m.name} ({m.country})</option>)}
        </select>
      </Field>
      {match.length > 0 && cust === 'new' && <p className="mt-2 text-[12px] text-amber-700 dark:text-amber-300">A similar customer already exists. Linking avoids a duplicate customer ID.</p>}
      <label className="mt-4 flex items-center gap-2 text-[13px] font-semibold ink"><input type="checkbox" checked={opp} onChange={(e) => setOpp(e.target.checked)} className="h-4 w-4 accent-[#0b5563]" />Create an opportunity</label>
      {opp && <Field label="Opportunity name" className="mt-3"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>}
    </Modal>
  )
}

// ---------------------------------------------------------------- Timeline
export function Timeline({ items, showLink }: { items: any[]; showLink?: boolean }) {
  const { openDrawer } = useApp()
  if (!items?.length) return <div className="text-[13px] muted py-4">No activities recorded yet.</div>
  return (
    <ol className="relative border-l-2 bd ml-2 space-y-4">
      {items.map((a) => {
        const overdue = !a.completed_at && new Date(a.due_at) < new Date()
        return (
          <li key={a.id} className="ml-4">
            <span className={clsx('absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full ring-4 ring-[color:var(--surface)]', a.completed_at ? 'bg-[color:var(--color-brand-500)]' : overdue ? 'bg-red-500' : 'bg-amber-400')} />
            <button className="text-left w-full" onClick={() => openDrawer(<ActivityForm id={a.id} onClose={() => openDrawer(null)} />)}>
              <div className="flex flex-wrap items-center gap-2 text-[12px]"><span className="font-bold ink">{a.activity_type}</span><span className="faint">{dateTime(a.completed_at || a.due_at)}</span>
                {!a.completed_at && <Badge tone={overdue ? 'red' : 'amber'}>{overdue ? 'Overdue' : 'Planned'}</Badge>}{showLink && a.link && <span className="muted">· {a.link}</span>}</div>
              <div className="text-[13px] ink font-semibold">{a.subject}</div>
              {a.notes && <div className="text-[12.5px] muted">{a.notes}</div>}
              {a.outcome && <div className="text-[12.5px] mt-0.5"><span className="muted">Outcome:</span> <span className="ink">{a.outcome}</span></div>}
              {a.next_action && <div className="text-[12.5px]"><span className="muted">Next:</span> <span className="ink">{a.next_action}</span></div>}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

// ---------------------------------------------------------------- Customer form
export function CustomerForm({ onClose, id }: { onClose: () => void; id?: string }) {
  const { user, can, execs, go } = useApp()
  const { run, busy } = useAction()
  const existing = useQuery(() => (id ? one(`select * from crm.customers where id = $1`, [id]) : Promise.resolve(null)), [id])
  const [f, setF] = useState<any>(null)
  const [err, setErr] = useState<Record<string, string>>({})
  const [dups, setDups] = useState<any[]>([])
  useEffect(() => {
    if (id && existing.data) setF(existing.data)
    else if (!id && !f) setF({ legal_name: '', trading_name: '', customer_type: 'Industrial Customer', industry: '', country: 'India', state: '', city: '', registered_address: '', billing_address: '', shipping_address: '', website: '', tax_id: '', currency: 'INR', payment_terms: '45 days', credit_days: 45, annual_potential: '', owner_id: defaultOwner(user, can, execs), status: 'Prospect', key_account_tier: 'Standard', contact_name: '', contact_email: '', contact_phone: '', contact_designation: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data])
  useEffect(() => {
    if (!f || (f.legal_name || '').length < 3) { setDups([]); return }
    const h = setTimeout(async () => setDups((await q(`select * from crm.find_duplicates($1, null, null, $2)`, [f.legal_name, id || null]).catch(() => [])).filter((x: any) => x.kind === 'customer')), 350)
    return () => clearTimeout(h)
  }, [f?.legal_name])
  if (!f) return <Drawer title="Customer" onClose={onClose}><SkeletonRows /></Drawer>
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const save = async () => {
    const e: Record<string, string> = {}
    if (!f.legal_name?.trim()) e.legal_name = 'Legal name is required'
    if (!f.country) e.country = 'Country is required'
    if (f.country === 'India' && f.tax_id && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(f.tax_id.toUpperCase())) e.tax_id = 'GSTIN format looks invalid (15 characters)'
    if (!id && f.contact_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.contact_email)) e.contact_email = 'Enter a valid e-mail'
    setErr(e); if (Object.keys(e).length) return
    const cols = ['legal_name', 'trading_name', 'customer_type', 'industry', 'country', 'state', 'city', 'registered_address', 'billing_address', 'shipping_address', 'website', 'tax_id', 'currency', 'payment_terms', 'credit_days', 'annual_potential', 'owner_id', 'status', 'key_account_tier']
    const vals = cols.map((c) => (f[c] === '' ? null : f[c]))
    const r = await run(() => tx(async (t) => {
      if (id) { await t.query(`update crm.customers set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [id, ...vals]); return id }
      const [row] = await t.query(`insert into crm.customers(${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`, vals)
      if (f.contact_name?.trim()) await t.query(`insert into crm.customer_contacts(customer_id, full_name, designation, email, phone, is_primary) values ($1,$2,$3,$4,$5,true)`, [row.id, f.contact_name, f.contact_designation || null, f.contact_email || null, f.contact_phone || null])
      return row.id
    }), id ? 'Customer updated' : 'Customer created')
    if (r) { onClose(); if (!id) go({ page: 'account', id: r }) }
  }
  return (
    <Drawer title={id ? `Edit ${f.code}` : 'New customer'} subtitle="One customer ID across all group companies and product categories." onClose={onClose} width={760}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : id ? 'Save changes' : 'Create customer'}</button></>}>
      {dups.length > 0 && <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30 p-3.5 text-[12.5px] text-amber-900 dark:text-amber-100"><b className="flex items-center gap-2"><AlertTriangle size={15} />Similar customers already exist</b>
        <ul className="mt-1.5">{dups.map((d) => <li key={d.id}>{d.code} · {d.name} ({d.country}) · owner {d.owner_name}</li>)}</ul></div>}
      <Section title="Company">
        <Field label="Legal company name" required error={err.legal_name}><input className="input" value={f.legal_name} onChange={(e) => set('legal_name', e.target.value)} aria-invalid={!!err.legal_name} /></Field>
        <Field label="Trading name"><input className="input" value={f.trading_name || ''} onChange={(e) => set('trading_name', e.target.value)} /></Field>
        <Field label="Customer type" required><select className="input" value={f.customer_type} onChange={(e) => set('customer_type', e.target.value)}>{CUSTOMER_TYPES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Industry"><input className="input" value={f.industry || ''} onChange={(e) => set('industry', e.target.value)} /></Field>
        <Field label="Country" required><select className="input" value={f.country} onChange={(e) => set('country', e.target.value)}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="State"><input className="input" value={f.state || ''} onChange={(e) => set('state', e.target.value)} /></Field>
        <Field label="City"><input className="input" value={f.city || ''} onChange={(e) => set('city', e.target.value)} /></Field>
        <Field label="Website"><input className="input" value={f.website || ''} onChange={(e) => set('website', e.target.value)} /></Field>
        <Field label={f.country === 'India' ? 'GSTIN' : 'Tax registration'} error={err.tax_id}><input className="input uppercase" value={f.tax_id || ''} onChange={(e) => set('tax_id', e.target.value.toUpperCase())} /></Field>
        <Field label="Status"><select className="input" value={f.status} onChange={(e) => set('status', e.target.value)}>{['Prospect', 'Active', 'Dormant', 'Inactive', 'Blacklisted'].map((c) => <option key={c}>{c}</option>)}</select></Field>
      </Section>
      <Section title="Addresses" cols={1}>
        <Field label="Registered address"><input className="input" value={f.registered_address || ''} onChange={(e) => set('registered_address', e.target.value)} /></Field>
        <Field label="Billing address"><input className="input" value={f.billing_address || ''} onChange={(e) => set('billing_address', e.target.value)} /></Field>
        <Field label="Shipping address"><input className="input" value={f.shipping_address || ''} onChange={(e) => set('shipping_address', e.target.value)} /></Field>
      </Section>
      <Section title="Commercial">
        <Field label="Currency"><select className="input" value={f.currency} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Payment terms"><input className="input" value={f.payment_terms || ''} onChange={(e) => set('payment_terms', e.target.value)} /></Field>
        <Field label="Credit period (days)"><input className="input" type="number" min={0} value={f.credit_days ?? ''} onChange={(e) => set('credit_days', e.target.value)} /></Field>
        <Field label="Annual business potential (INR)"><input className="input" type="number" min={0} value={f.annual_potential ?? ''} onChange={(e) => set('annual_potential', e.target.value)} /></Field>
        <Field label="Account owner"><SellerSelect value={f.owner_id} onChange={(v) => set('owner_id', v)} disabled={!can('records.reassign')} /></Field>
        <Field label="Key account classification"><select className="input" value={f.key_account_tier} onChange={(e) => set('key_account_tier', e.target.value)}>{['Strategic', 'Key', 'Growth', 'Standard'].map((c) => <option key={c}>{c}</option>)}</select></Field>
      </Section>
      {!id && <Section title="Primary contact (optional)">
        <Field label="Full name"><input className="input" value={f.contact_name} onChange={(e) => set('contact_name', e.target.value)} /></Field>
        <Field label="Designation"><input className="input" value={f.contact_designation} onChange={(e) => set('contact_designation', e.target.value)} /></Field>
        <Field label="E-mail" error={err.contact_email}><input className="input" value={f.contact_email} onChange={(e) => set('contact_email', e.target.value)} /></Field>
        <Field label="Phone"><input className="input" value={f.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} /></Field>
      </Section>}
    </Drawer>
  )
}

// ---------------------------------------------------------------- Opportunity form
export function OpportunityForm({ onClose, id, customerId }: { onClose: () => void; id?: string; customerId?: string }) {
  const { user, can, categories, execs, filters, openDrawer } = useApp()
  const lk = useLookups()
  const cs = useCustomers()
  const { run, busy } = useAction()
  const existing = useQuery(() => (id ? one(`select * from crm.opportunities where id = $1`, [id]) : Promise.resolve(null)), [id])
  const [f, setF] = useState<any>(null)
  const [err, setErr] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!lk.data) return
    if (id && existing.data) setF(existing.data)
    else if (!id && !f) {
      const cat = filters.categoryId !== 'all' ? filters.categoryId : categories[0]?.id
      setF({ title: '', customer_id: customerId || null, category_id: cat, product_id: null, requirement: '', quantity: '', unit_price: '', currency: 'INR', expected_close: localISO(new Date(Date.now() + 45 * 864e5)),
        stage_id: stagesFor(lk.data.stages, cat)[0]?.id, owner_id: defaultOwner(user, can, execs), next_action: '', next_action_date: '' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data, lk.data])
  if (!f || !lk.data || !cs.data) return <Drawer title="Opportunity" onClose={onClose}><SkeletonRows /></Drawer>
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const stages = stagesFor(lk.data.stages, f.category_id).filter((s: any) => id || (!s.is_won && !s.is_lost))
  const save = async () => {
    const e: Record<string, string> = {}
    if (!f.title?.trim()) e.title = 'Give the opportunity a name'
    if (!f.customer_id) e.customer_id = 'Choose a customer'
    if (!(Number(f.quantity) > 0)) e.quantity = 'Quantity must be above zero'
    if (!(Number(f.unit_price) >= 0) || f.unit_price === '') e.unit_price = 'Enter the estimated unit price'
    if (!f.expected_close) e.expected_close = 'Expected closure date is required'
    setErr(e); if (Object.keys(e).length) return
    const cols = ['title', 'customer_id', 'category_id', 'product_id', 'requirement', 'quantity', 'unit_price', 'currency', 'expected_close', 'stage_id', 'owner_id', 'next_action', 'next_action_date']
    const vals = cols.map((c) => (f[c] === '' ? null : f[c]))
    const r = await run(async () => {
      if (id) { await q(`update crm.opportunities set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [id, ...vals]); return id }
      return (await one(`insert into crm.opportunities(${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`, vals))!.id
    }, id ? 'Opportunity updated' : 'Opportunity created')
    if (r) openDrawer(<OpportunityDrawer id={r} />)
  }
  return (
    <Drawer title={id ? `Edit ${f.code}` : 'New opportunity'} onClose={onClose} width={720}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : id ? 'Save changes' : 'Create opportunity'}</button></>}>
      <Section title="Deal">
        <Field label="Opportunity name" required error={err.title} className="sm:col-span-2"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. CHEM-15 annual contract" /></Field>
        <Field label="Customer" required error={err.customer_id}><Combo value={f.customer_id} invalid={!!err.customer_id} onChange={(v, o) => { set('customer_id', v); const c = cs.data!.find((x: any) => x.id === v); if (c && !id) set('currency', c.currency) }}
          options={cs.data!.map((c: any) => ({ id: c.id, label: c.legal_name, sub: `${c.code} · ${c.country}` }))} /></Field>
        <Field label="Product category" required><select className="input" value={f.category_id} disabled={!!id} onChange={(e) => { set('category_id', e.target.value); set('product_id', null); set('stage_id', stagesFor(lk.data!.stages, e.target.value)[0]?.id) }}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Product / SKU" className="sm:col-span-2"><ProductSelector categoryId={f.category_id} value={f.product_id} products={lk.data.products} onChange={(v, p) => { set('product_id', v); if (p && !f.unit_price) set('unit_price', f.currency === 'INR' ? p.base_price : Math.round((p.base_price / 87) * 100) / 100); if (p && !f.quantity) set('quantity', p.moq) }} /></Field>
        <Field label="Requirement" className="sm:col-span-2"><textarea className="input" value={f.requirement || ''} onChange={(e) => set('requirement', e.target.value)} /></Field>
      </Section>
      <Section title="Value and timing" cols={3}>
        <Field label="Quantity" required error={err.quantity}><input className="input" type="number" min={0} value={f.quantity} onChange={(e) => set('quantity', e.target.value)} /></Field>
        <Field label="Estimated unit price" required error={err.unit_price}><input className="input" type="number" min={0} step="0.0001" value={f.unit_price} onChange={(e) => set('unit_price', e.target.value)} /></Field>
        <Field label="Currency"><select className="input" value={f.currency} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Estimated deal value"><div className="input flex items-center font-bold bg-transparent">{money(Number(f.quantity || 0) * Number(f.unit_price || 0), f.currency)}</div></Field>
        <Field label="Expected closure" required error={err.expected_close}><input className="input" type="date" value={f.expected_close || ''} onChange={(e) => set('expected_close', e.target.value)} /></Field>
        <Field label="Stage" hint="Probability follows the stage"><select className="input" value={f.stage_id} onChange={(e) => set('stage_id', e.target.value)}>{stages.map((s: any) => <option key={s.id} value={s.id}>{s.name} ({s.probability}%)</option>)}</select></Field>
      </Section>
      <Section title="Ownership and next step">
        <Field label="Primary sales executive"><SellerSelect value={f.owner_id} onChange={(v) => set('owner_id', v)} disabled={!can('records.reassign')} /></Field>
        <div />
        <Field label="Next action"><input className="input" value={f.next_action || ''} onChange={(e) => set('next_action', e.target.value)} /></Field>
        <Field label="Next action date"><input className="input" type="date" value={f.next_action_date || ''} onChange={(e) => set('next_action_date', e.target.value)} /></Field>
      </Section>
    </Drawer>
  )
}

// ---------------------------------------------------------------- Opportunity detail
export function OpportunityDrawer({ id }: { id: string }) {
  const { openDrawer, can, go, user, allUsers } = useApp()
  const close = () => openDrawer(null)
  const lk = useLookups()
  const { run, busy } = useAction()
  const [tab, setTab] = useState('overview')
  const [modal, setModal] = useState<null | 'lost' | 'won' | 'credit' | 'assign' | 'competitor'>(null)
  const d = useQuery(async () => {
    const o = await one(`select o.*, c.legal_name as customer, c.country, s.name as stage, s.seq, s.is_won, s.is_lost, p.model_code, p.name as product_name, pc.name as category,
        round(o.value * crm.fx(o.currency, current_date)) as value_inr, extract(day from now() - o.created_at)::int as age, extract(day from now() - o.stage_changed_at)::int as in_stage
        from crm.opportunities o join crm.customers c on c.id = o.customer_id join crm.opportunity_stages s on s.id = o.stage_id join crm.product_categories pc on pc.id = o.category_id
        left join crm.products p on p.id = o.product_id where o.id = $1`, [id])
    if (!o) return null
    const [credits, acts, samples, quotes, comps, orders] = await Promise.all([
      q(`select c.*, u.full_name, u.avatar_color from crm.opportunity_credits c join crm.users u on u.id = c.user_id where opportunity_id = $1 order by share_pct desc`, [id]),
      q(`select * from crm.activities where opportunity_id = $1 order by coalesce(completed_at, due_at) desc`, [id]),
      q(`select s.*, p.model_code from crm.samples s join crm.products p on p.id = s.product_id where opportunity_id = $1 order by requested_at desc`, [id]),
      q(`select id, number, version, status, total, currency, quote_date, valid_until from crm.quotations where opportunity_id = $1 order by number, version desc`, [id]),
      q(`select oc.*, c.name from crm.opportunity_competitors oc join crm.competitors c on c.id = oc.competitor_id where opportunity_id = $1`, [id]),
      q(`select id, code, customer_po, total, currency, status, order_date from crm.sales_orders where opportunity_id = $1`, [id]),
    ])
    return { o, credits, acts, samples, quotes, comps, orders }
  }, [id])
  if (!d.data && d.loading) return <Drawer title="Opportunity" onClose={close}><SkeletonRows n={8} /></Drawer>
  if (!d.data || !lk.data) return <Drawer title="Opportunity" onClose={close}><Empty title="This opportunity is not available" text="It may not be assigned to you." /></Drawer>
  const { o, credits, acts, samples, quotes, comps, orders } = d.data
  const stages = stagesFor(lk.data.stages, o.category_id)
  const open = !o.is_won && !o.is_lost
  const editable = can('opportunities.manage')
  const moveStage = (sid: string) => run(() => q(`update crm.opportunities set stage_id = $2 where id = $1`, [id, sid]), 'Stage updated')
  return (
    <Drawer title={o.title} width={860} onClose={close} badge={<Badge>{o.is_won ? 'Won' : o.is_lost ? 'Lost' : 'Open'}</Badge>}
      subtitle={<><button className="font-semibold text-[color:var(--color-brand-600)] hover:underline" onClick={() => go({ page: 'account', id: o.customer_id })}>{o.customer}</button> · {o.code} · <CatChip id={o.category_id} /></>}
      footer={editable && <>
        <button className="btn btn-outline" onClick={() => openDrawer(<OpportunityForm id={id} onClose={() => openDrawer(<OpportunityDrawer id={id} />)} />)}>Edit</button>
        {can('records.reassign') && <button className="btn btn-outline" onClick={() => setModal('assign')}><Shuffle size={15} />Reassign</button>}
        <button className="btn btn-outline" onClick={() => openDrawer(<ActivityForm link={{ opportunity_id: id, customer_id: o.customer_id }} onClose={() => openDrawer(<OpportunityDrawer id={id} />)} />)}><Phone size={15} />Log activity</button>
        {open && <><button className="btn btn-outline text-red-600" onClick={() => setModal('lost')}>Mark lost</button><button className="btn btn-primary" onClick={() => setModal('won')}><Check size={15} />Mark won</button></>}
      </>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl surface-2 border bd">
        <Stat label="Deal value" value={money(o.value, o.currency, true)} sub={o.currency !== 'INR' ? `≈ ${inr(o.value_inr)}` : `${num(o.quantity)} × ${money(o.unit_price, o.currency)}`} />
        <Stat label="Probability / weighted" value={`${o.probability}%`} sub={`${inr((o.value_inr * o.probability) / 100)} weighted`} />
        <Stat label="Expected closure" value={date(o.expected_close)} sub={open && new Date(o.expected_close) < new Date() ? <span className="text-red-600 font-semibold">Overdue</span> : undefined} />
        <Stat label="Age / in stage" value={`${o.age} d / ${o.in_stage} d`} sub={open && o.in_stage > 21 ? <span className="text-amber-600 font-semibold">Stalled</span> : undefined} />
      </div>
      {/* stage stepper */}
      <div className="mt-5 overflow-x-auto scroll-thin pb-1">
        <div className="flex gap-1 min-w-max">
          {stages.filter((s: any) => !s.is_lost).map((s: any) => {
            const done = s.seq < o.seq || o.is_won, cur = s.id === o.stage_id
            return (
              <button key={s.id} disabled={!editable || !open || busy || s.is_won} onClick={() => moveStage(s.id)} title={`${s.name} · ${s.probability}%`}
                className={clsx('h-9 px-3 text-[12px] font-bold whitespace-nowrap first:rounded-l-lg last:rounded-r-lg transition-colors',
                  cur ? 'bg-[color:var(--color-brand-700)] text-white' : done ? 'bg-[color:var(--color-brand-100)] text-[color:var(--color-brand-800)] dark:bg-[color:var(--color-brand-800)] dark:text-white' : 'surface-2 muted border bd hover:text-[color:var(--ink)]')}>
                {done && !cur ? <Check size={12} className="inline -mt-0.5 mr-1" /> : null}{s.name}
              </button>)
          })}
        </div>
      </div>
      {o.is_lost && <div className="mt-3 rounded-xl bg-red-50 dark:bg-red-500/10 text-red-800 dark:text-red-200 p-3 text-[13px]"><b>Lost:</b> {o.loss_reason}</div>}
      {o.is_won && <div className="mt-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 p-3 text-[13px]"><b>Won</b> on {date(o.closed_at)}{o.win_reason ? ` · ${o.win_reason}` : ''}</div>}

      <div className="mt-5"><Tabs value={tab} onChange={setTab} tabs={[{ key: 'overview', label: 'Overview' }, { key: 'activity', label: 'Activities', count: acts.length }, { key: 'samples', label: 'Samples', count: samples.length },
        { key: 'quotes', label: 'Quotations', count: quotes.length }, { key: 'orders', label: 'Orders', count: orders.length }, { key: 'competition', label: 'Competition', count: comps.length }]} /></div>
      <div className="pt-4">
        {tab === 'overview' && <>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
            {[['Product', o.model_code ? `${o.model_code} — ${o.product_name}` : '—'], ['Quantity', num(o.quantity)], ['Primary executive', <UserCell id={o.owner_id} />], ['Next action', o.next_action || '—'],
              ['Next action date', date(o.next_action_date)], ['Last activity', ago(o.last_activity_at)]].map(([k, v]: any) => (
              <div key={k} className="flex justify-between gap-3 border-b bd pb-2"><dt className="muted">{k}</dt><dd className="ink font-semibold text-right">{v}</dd></div>))}
          </dl>
          {o.requirement && <p className="mt-4 text-[13px] ink surface-2 rounded-xl p-3 border bd">{o.requirement}</p>}
          <div className="mt-5 flex items-center justify-between"><h4 className="font-bold ink">Sales credit split</h4>
            {editable && (o.owner_id === user.id || can('records.reassign')) && open && <button className="btn btn-sm btn-outline" onClick={() => setModal('credit')}><UserPlus size={14} />Edit split</button>}</div>
          <p className="text-[12px] muted mb-2">Revenue is attributed by share. Shares always total 100%, so team totals never double count.</p>
          <div className="space-y-2">{credits.map((c: any) => (
            <div key={c.user_id} className="flex items-center gap-3"><Avatar name={c.full_name} color={c.avatar_color} size={26} /><div className="flex-1 min-w-0"><div className="text-[13px] font-semibold ink">{c.full_name}</div><div className="text-[11.5px] muted">{c.role}</div></div>
              <div className="w-40"><div className="h-2 rounded-full bg-[color:var(--border)] overflow-hidden"><div className="h-full bg-[color:var(--color-brand-500)]" style={{ width: `${c.share_pct}%` }} /></div></div>
              <div className="w-24 text-right text-[13px] font-bold ink tabular-nums">{c.share_pct}% · {inr((o.value_inr * c.share_pct) / 100)}</div></div>))}</div>
        </>}
        {tab === 'activity' && <Timeline items={acts} />}
        {tab === 'samples' && <MiniList rows={samples} empty="No samples for this deal." action={editable && open ? <button className="btn btn-sm btn-outline" onClick={() => openDrawer(<SampleForm onClose={() => openDrawer(<OpportunityDrawer id={id} />)} opp={o} />)}><Plus size={14} />Request sample</button> : null}
          render={(s) => <><span className="font-semibold">{s.code}</span><span className="muted">{s.model_code} · {num(s.quantity)}</span><Badge>{s.status}</Badge></>} onClick={(s) => openDrawer(<SampleDrawer id={s.id} />)} />}
        {tab === 'quotes' && <QuoteList quotes={quotes} opp={o} editable={editable} />}
        {tab === 'orders' && <MiniList rows={orders} empty="No orders yet." render={(s) => <><span className="font-semibold">{s.code}</span><span className="muted">PO {s.customer_po} · {date(s.order_date)}</span><span className="font-bold">{money(s.total, s.currency, true)}</span><Badge>{s.status}</Badge></>} onClick={() => go('orders')}
          action={o.is_won && can('orders.manage') ? <OrderButton opp={o} /> : null} />}
        {tab === 'competition' && <>
          {comps.length === 0 && <div className="text-[13px] muted mb-3">No competitor intelligence captured for this deal.</div>}
          <div className="space-y-3">{comps.map((c: any) => (
            <div key={c.id} className="rounded-xl border bd p-3.5 text-[13px]">
              <div className="flex items-center justify-between"><b className="ink">{c.name}</b>{c.is_existing_supplier && <Badge tone="amber">Existing supplier</Badge>}</div>
              <div className="mt-1 grid sm:grid-cols-2 gap-2 muted">
                <div>Product: <span className="ink">{c.competitor_product || '—'}</span></div><div>Price: <span className="ink">{c.competitor_price ? money(c.competitor_price, c.price_currency) : '—'}</span></div>
                <div>Customer prefers: <span className="ink">{c.customer_preference_reason || '—'}</span></div><div>Our advantage: <span className="ink">{c.our_advantage || '—'}</span></div>
              </div>
            </div>))}</div>
          {editable && <button className="btn btn-sm btn-outline mt-3" onClick={() => setModal('competitor')}><Plus size={14} />Add competitor</button>}
        </>}
      </div>
      {modal === 'lost' && <ReasonModal title="Mark opportunity as lost" label="Loss reason" options={['Price — competitor cheaper', 'Lead time too long', 'Sample rejected — fit/feel', 'Project cancelled by customer', 'Lost to incumbent supplier', 'Certification not accepted', 'No budget']}
        onClose={() => setModal(null)} onSave={(r) => run(() => q(`update crm.opportunities set loss_reason = $2, stage_id = (select id from crm.opportunity_stages where is_lost and (category_id = $3 or (category_id is null and not exists (select 1 from crm.opportunity_stages x where x.category_id = $3))) limit 1) where id = $1`, [id, r, o.category_id]), 'Marked as lost').then(() => setModal(null))} />}
      {modal === 'won' && <ReasonModal title="Mark opportunity as won" label="Main reason we won" options={['Better chemical resistance data', 'Faster lead time', 'Price competitive', 'Strong sample approval', 'Existing relationship', 'Certifications / regulatory fit']}
        onClose={() => setModal(null)} onSave={(r) => run(() => q(`update crm.opportunities set win_reason = $2, stage_id = (select id from crm.opportunity_stages where is_won and (category_id = $3 or (category_id is null and not exists (select 1 from crm.opportunity_stages x where x.category_id = $3))) limit 1) where id = $1`, [id, r, o.category_id]), 'Marked as won — record the customer PO under Orders').then(() => { setModal(null); setTab('orders') })} />}
      {modal === 'assign' && <AssignModal current={o.owner_id} onClose={() => setModal(null)} onSave={(u) => run(() => q(`update crm.opportunities set owner_id = $2 where id = $1`, [id, u]), 'Opportunity reassigned').then(() => setModal(null))} />}
      {modal === 'credit' && <CreditSplit opp={o} credits={credits} onClose={() => setModal(null)} />}
      {modal === 'competitor' && <CompetitorModal oppId={id} competitors={lk.data.competitors} onClose={() => setModal(null)} currency={o.currency} />}
    </Drawer>
  )
}

function OrderButton({ opp }: { opp: any }) {
  const { openDrawer } = useApp()
  return <button className="btn btn-sm btn-primary" onClick={() => openDrawer(<OrderFormLazy opp={opp} />)}><Plus size={14} />Record customer PO</button>
}
function OrderFormLazy({ opp }: { opp: any }) {
  const [C, setC] = useState<any>(null)
  const { openDrawer } = useApp()
  useEffect(() => { import('./order').then((m) => setC(() => m.OrderForm)) }, [])
  return C ? <C opp={opp} onClose={() => openDrawer(<OpportunityDrawer id={opp.id} />)} /> : null
}
function QuoteList({ quotes, opp, editable }: { quotes: any[]; opp: any; editable: boolean }) {
  const { openDrawer } = useApp()
  const [E, setE] = useState<any>(null)
  useEffect(() => { import('./quotation').then((m) => setE(() => m.QuotationEditor)) }, [])
  const back = () => openDrawer(<OpportunityDrawer id={opp.id} />)
  return <MiniList rows={quotes} empty="No quotations yet." render={(s) => <><span className="font-semibold">{s.number} v{s.version}</span><span className="muted">{date(s.quote_date)}</span><span className="font-bold">{money(s.total, s.currency, true)}</span><Badge>{s.status}</Badge></>}
    onClick={(s) => E && openDrawer(<E id={s.id} onClose={back} />)} action={editable && E ? <button className="btn btn-sm btn-outline" onClick={() => openDrawer(<E opp={opp} onClose={back} />)}><Plus size={14} />New quotation</button> : null} />
}

export function MiniList({ rows, render, onClick, empty, action }: { rows: any[]; render: (r: any) => ReactNode; onClick?: (r: any) => void; empty: string; action?: ReactNode }) {
  return (
    <div>
      {!rows.length ? <div className="text-[13px] muted mb-3">{empty}</div> : (
        <div className="rounded-xl border bd divide-y divide-[color:var(--border)] mb-3">{rows.map((r) => (
          <button key={r.id} className="w-full flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-[13px] text-left hover:bg-[color:var(--color-brand-50)]/60 dark:hover:bg-white/5 [&>*:nth-child(2)]:flex-1" onClick={() => onClick?.(r)}>{render(r)}</button>))}</div>
      )}
      {action}
    </div>
  )
}

function CreditSplit({ opp, credits, onClose }: { opp: any; credits: any[]; onClose: () => void }) {
  const { allUsers } = useApp()
  const { run, busy } = useAction()
  const sellers = allUsers.filter((u) => u.is_active && ['sales_exec', 'sales_manager'].includes(u.role_code))
  const [rows, setRows] = useState(credits.map((c) => ({ user_id: c.user_id, share_pct: Number(c.share_pct), role: c.role })))
  const total = rows.reduce((s, r) => s + Number(r.share_pct || 0), 0)
  const valid = total === 100 && rows.some((r) => r.user_id === opp.owner_id) && new Set(rows.map((r) => r.user_id)).size === rows.length && rows.every((r) => r.share_pct > 0)
  return (
    <Modal title="Sales credit split" width={560} onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={!valid || busy} onClick={() => run(() => q(`select crm.set_opportunity_credits($1, $2)`, [opp.id, JSON.stringify(rows)]), 'Credit split saved').then(onClose)}>Save split</button></>}>
      <p className="text-[12.5px] muted mb-3">The primary executive must keep a share. The database rejects any split that does not total exactly 100%.</p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_130px_76px_32px] gap-2 items-center">
            <select className="input" value={r.user_id} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, user_id: e.target.value } : x)))} disabled={r.user_id === opp.owner_id}>{sellers.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>
            <select className="input" value={r.role} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} disabled={r.user_id === opp.owner_id}>{['Primary', 'Co-seller', 'Technical support', 'Key account'].map((x) => <option key={x}>{x}</option>)}</select>
            <div className="relative"><input className="input pr-6 text-right" type="number" min={1} max={100} value={r.share_pct} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, share_pct: Number(e.target.value) } : x)))} /><span className="absolute right-2.5 top-1/2 -translate-y-1/2 muted text-[12px]">%</span></div>
            <button className="btn btn-ghost btn-sm !px-1.5" disabled={r.user_id === opp.owner_id} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 size={15} /></button>
          </div>))}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <button className="btn btn-sm btn-outline" onClick={() => setRows([...rows, { user_id: sellers.find((u) => !rows.some((r) => r.user_id === u.id))?.id || '', share_pct: 0, role: 'Co-seller' }])}><Plus size={14} />Add executive</button>
        <span className={clsx('text-[13px] font-bold', total === 100 ? 'text-emerald-600' : 'text-red-600')}>Total {total}%</span>
      </div>
    </Modal>
  )
}

function CompetitorModal({ oppId, competitors, onClose, currency }: { oppId: string; competitors: any[]; onClose: () => void; currency: string }) {
  const { run, busy } = useAction()
  const [f, setF] = useState<any>({ competitor_id: competitors[0]?.id, competitor_product: '', competitor_price: '', is_existing_supplier: false, customer_preference_reason: '', our_advantage: '' })
  const set = (k: string, v: any) => setF({ ...f, [k]: v })
  return (
    <Modal title="Add competitor intelligence" width={560} onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy} onClick={() => run(() => q(`insert into crm.opportunity_competitors(opportunity_id, competitor_id, competitor_product, competitor_price, price_currency, is_existing_supplier, customer_preference_reason, our_advantage) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [oppId, f.competitor_id, f.competitor_product || null, f.competitor_price || null, currency, f.is_existing_supplier, f.customer_preference_reason || null, f.our_advantage || null]), 'Competitor added').then(onClose)}>Save</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Competitor"><select className="input" value={f.competitor_id} onChange={(e) => set('competitor_id', e.target.value)}>{competitors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Competitor product"><input className="input" value={f.competitor_product} onChange={(e) => set('competitor_product', e.target.value)} /></Field>
        <Field label={`Competitor price (${currency})`}><input className="input" type="number" value={f.competitor_price} onChange={(e) => set('competitor_price', e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-[13px] font-semibold ink mt-6"><input type="checkbox" checked={f.is_existing_supplier} onChange={(e) => set('is_existing_supplier', e.target.checked)} className="h-4 w-4 accent-[#0b5563]" />Customer's existing supplier</label>
        <Field label="Why the customer prefers them" className="sm:col-span-2"><input className="input" value={f.customer_preference_reason} onChange={(e) => set('customer_preference_reason', e.target.value)} /></Field>
        <Field label="Our competitive advantage" className="sm:col-span-2"><input className="input" value={f.our_advantage} onChange={(e) => set('our_advantage', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Activity form
export function ActivityForm({ onClose, id, link }: { onClose: () => void; id?: string; link?: { lead_id?: string; customer_id?: string; opportunity_id?: string } }) {
  const { user, can } = useApp()
  const { run, busy } = useAction()
  const { confirm, node } = useConfirm()
  const opts = useQuery(async () => ({
    leads: await q(`select id, code, company_name from crm.leads where status not in ('Converted','Disqualified') order by company_name`),
    customers: await q(`select id, code, legal_name from crm.customers order by legal_name`),
    opps: await q(`select o.id, o.code, o.title, o.customer_id from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where not s.is_won and not s.is_lost order by o.title`),
    existing: id ? await one(`select * from crm.activities where id = $1`, [id]) : null,
  }), [id])
  const [f, setF] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!opts.data || f) return
    if (opts.data.existing) { const e = opts.data.existing; setF({ ...e, due: toLocalInput(e.due_at), done: !!e.completed_at }) }
    else setF({ activity_type: 'Phone Call', subject: '', notes: '', due: toLocalInput(new Date(Date.now() + 3600e3).toISOString()), done: false, outcome: '', next_action: '', lead_id: link?.lead_id || null, customer_id: link?.customer_id || null, opportunity_id: link?.opportunity_id || null, owner_id: user.id, followup: '' })
  }, [opts.data])
  if (!f) return <Drawer title="Activity" onClose={onClose}><SkeletonRows /></Drawer>
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const save = async () => {
    if (!f.subject.trim()) return setErr('Add a subject')
    if (!f.lead_id && !f.customer_id && !f.opportunity_id) return setErr('Link the activity to a lead, customer or opportunity')
    const due = new Date(f.due).toISOString()
    const ok = await run(() => tx(async (t) => {
      if (id) await t.query(`update crm.activities set activity_type=$2, subject=$3, notes=$4, due_at=$5, completed_at=$6, outcome=$7, next_action=$8, lead_id=$9, customer_id=$10, opportunity_id=$11 where id=$1`,
        [id, f.activity_type, f.subject, f.notes || null, due, f.done ? (f.completed_at || new Date().toISOString()) : null, f.outcome || null, f.next_action || null, f.lead_id, f.customer_id, f.opportunity_id])
      else await t.query(`insert into crm.activities(activity_type, subject, notes, due_at, completed_at, outcome, next_action, owner_id, lead_id, customer_id, opportunity_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [f.activity_type, f.subject, f.notes || null, due, f.done ? new Date().toISOString() : null, f.outcome || null, f.next_action || null, user.id, f.lead_id, f.customer_id, f.opportunity_id])
      if (f.done && f.followup) await t.query(`insert into crm.activities(activity_type, subject, due_at, owner_id, lead_id, customer_id, opportunity_id) values ($1,$2,$3,$4,$5,$6,$7)`,
        [f.activity_type, f.next_action || `Follow up: ${f.subject}`, new Date(f.followup).toISOString(), user.id, f.lead_id, f.customer_id, f.opportunity_id])
      if (f.opportunity_id && f.next_action) await t.query(`update crm.opportunities set next_action = $2, next_action_date = coalesce($3::date, next_action_date) where id = $1`, [f.opportunity_id, f.next_action, f.followup ? f.followup.slice(0, 10) : null])
      return true
    }), id ? 'Activity updated' : f.done ? 'Activity logged' : 'Follow-up scheduled')
    if (ok) onClose()
  }
  const del = async () => { if (await confirm('Delete activity', 'This removes the activity from the timeline.', 'Delete', true)) { const ok = await run(() => q(`delete from crm.activities where id = $1`, [id]), 'Activity deleted'); if (ok !== undefined) onClose() } }
  return (
    <Drawer title={id ? 'Activity' : 'Log activity or schedule follow-up'} onClose={onClose} width={620}
      footer={<>{id && <button className="btn btn-outline text-red-600 mr-auto" onClick={del}><Trash2 size={14} />Delete</button>}<button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>Save</button></>}>
      {err && <div className="mb-4 rounded-lg bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300 text-[13px] px-3 py-2">{err}</div>}
      <Section title="What">
        <Field label="Type"><select className="input" value={f.activity_type} onChange={(e) => set('activity_type', e.target.value)}>{ACTIVITY_TYPES.map((a) => <option key={a}>{a}</option>)}</select></Field>
        <Field label="Date and time"><input className="input" type="datetime-local" value={f.due} onChange={(e) => set('due', e.target.value)} /></Field>
        <Field label="Subject" required className="sm:col-span-2"><input className="input" value={f.subject} onChange={(e) => set('subject', e.target.value)} placeholder="e.g. Follow up on CHEM-15 sample feedback" /></Field>
        <Field label="Notes" className="sm:col-span-2"><textarea className="input" value={f.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
      </Section>
      <Section title="Linked to (at least one)" cols={1}>
        <Field label="Opportunity"><Combo value={f.opportunity_id} onChange={(v, o) => { set('opportunity_id', v); const op = opts.data!.opps.find((x: any) => x.id === v); if (op) set('customer_id', op.customer_id) }} placeholder="None" options={opts.data!.opps.map((o: any) => ({ id: o.id, label: o.title, sub: o.code }))} /></Field>
        <Field label="Customer"><Combo value={f.customer_id} onChange={(v) => set('customer_id', v)} placeholder="None" options={opts.data!.customers.map((o: any) => ({ id: o.id, label: o.legal_name, sub: o.code }))} /></Field>
        <Field label="Lead"><Combo value={f.lead_id} onChange={(v) => set('lead_id', v)} placeholder="None" options={opts.data!.leads.map((o: any) => ({ id: o.id, label: o.company_name, sub: o.code }))} /></Field>
      </Section>
      <label className="flex items-center gap-2 text-[13px] font-bold ink mb-4"><input type="checkbox" className="h-4 w-4 accent-[#0b5563]" checked={f.done} onChange={(e) => set('done', e.target.checked)} />Completed — record the outcome</label>
      {f.done && <Section title="Outcome">
        <Field label="Meeting outcome" className="sm:col-span-2"><input className="input" value={f.outcome || ''} onChange={(e) => set('outcome', e.target.value)} placeholder="e.g. Customer asked for revised price" /></Field>
        <Field label="Next action"><input className="input" value={f.next_action || ''} onChange={(e) => set('next_action', e.target.value)} /></Field>
        {!id && <Field label="Schedule follow-up on"><input className="input" type="datetime-local" value={f.followup} onChange={(e) => set('followup', e.target.value)} /></Field>}
      </Section>}
      {node}
    </Drawer>
  )
}
const toLocalInput = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

// ---------------------------------------------------------------- Samples
export function SampleForm({ onClose, opp }: { onClose: () => void; opp?: any }) {
  const { user } = useApp()
  const lk = useLookups(); const cs = useCustomers()
  const { run, busy } = useAction()
  const opps = useQuery(() => q(`select o.id, o.code, o.title, o.customer_id, o.category_id, o.product_id from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where not s.is_won and not s.is_lost order by title`), [])
  const [f, setF] = useState<any>({ customer_id: opp?.customer_id || null, opportunity_id: opp?.id || null, product_id: opp?.product_id || null, category_id: opp?.category_id || null, specification: '', quantity: 24, expected_feedback_date: '' })
  const [err, setErr] = useState<string | null>(null)
  if (!lk.data || !cs.data || !opps.data) return <Drawer title="Sample request" onClose={onClose}><SkeletonRows /></Drawer>
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }))
  const save = async () => {
    if (!f.customer_id || !f.product_id || !(f.quantity > 0)) return setErr('Customer, product and a quantity above zero are required')
    const ok = await run(() => q(`insert into crm.samples(customer_id, opportunity_id, product_id, specification, quantity, expected_feedback_date, owner_id) values ($1,$2,$3,$4,$5,$6,$7)`,
      [f.customer_id, f.opportunity_id, f.product_id, f.specification || null, f.quantity, f.expected_feedback_date || null, user.id]), 'Sample requested')
    if (ok !== undefined) onClose()
  }
  const prods = lk.data.products.filter((p: any) => p.sample_available && (!f.category_id || p.category_id === f.category_id))
  return (
    <Drawer title="New sample request" onClose={onClose} width={620} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>Request sample</button></>}>
      {err && <div className="mb-4 rounded-lg bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300 text-[13px] px-3 py-2">{err}</div>}
      <Section title="Request" cols={1}>
        <Field label="Opportunity"><Combo value={f.opportunity_id} placeholder="None" onChange={(v) => { const o = opps.data!.find((x: any) => x.id === v); setF({ ...f, opportunity_id: v, customer_id: o?.customer_id, category_id: o?.category_id, product_id: o?.product_id || f.product_id }) }} options={opps.data.map((o: any) => ({ id: o.id, label: o.title, sub: o.code }))} /></Field>
        <Field label="Customer" required><Combo value={f.customer_id} onChange={(v) => set('customer_id', v)} options={cs.data.map((c: any) => ({ id: c.id, label: c.legal_name, sub: c.code }))} /></Field>
        <Field label="Product" required><Combo value={f.product_id} onChange={(v, o) => set('product_id', v)} options={prods.map((p: any) => ({ id: p.id, label: `${p.model_code} — ${p.name}`, sub: p.family }))} /></Field>
        <Field label="Specification"><textarea className="input" value={f.specification} onChange={(e) => set('specification', e.target.value)} placeholder="Size, length, thickness, packaging, labelling…" /></Field>
      </Section>
      <Section title="Logistics">
        <Field label="Quantity" required><input className="input" type="number" min={1} value={f.quantity} onChange={(e) => set('quantity', Number(e.target.value))} /></Field>
        <Field label="Expected feedback date"><input className="input" type="date" value={f.expected_feedback_date} onChange={(e) => set('expected_feedback_date', e.target.value)} /></Field>
      </Section>
    </Drawer>
  )
}

export const SAMPLE_FLOW = ['Requested', 'Internal Review', 'Preparation', 'Dispatched', 'Received', 'Evaluation Pending', 'Approved', 'Rejected']
export function SampleDrawer({ id }: { id: string }) {
  const { openDrawer, go } = useApp()
  const close = () => openDrawer(null)
  const { run, busy } = useAction()
  const d = useQuery(() => one(`select s.*, c.legal_name as customer, p.model_code, p.name as product, o.title as opp_title from crm.samples s join crm.customers c on c.id = s.customer_id join crm.products p on p.id = s.product_id left join crm.opportunities o on o.id = s.opportunity_id where s.id = $1`, [id]), [id])
  const [f, setF] = useState<any>({})
  useEffect(() => { if (d.data) setF({ courier: d.data.courier || '', tracking_number: d.data.tracking_number || '', expected_feedback_date: d.data.expected_feedback_date || '', evaluation_result: d.data.evaluation_result || '', customer_comments: d.data.customer_comments || '' }) }, [d.data])
  if (!d.data) return <Drawer title="Sample" onClose={close}><SkeletonRows /></Drawer>
  const s = d.data
  const idx = SAMPLE_FLOW.indexOf(s.status)
  const closed = ['Approved', 'Rejected'].includes(s.status)
  const nextStatus = idx < 5 ? SAMPLE_FLOW[idx + 1] : null
  const advance = (st: string) => run(() => q(`update crm.samples set status = $2, courier = $3, tracking_number = $4, expected_feedback_date = $5, evaluation_result = $6, customer_comments = $7 where id = $1`,
    [id, st, f.courier || null, f.tracking_number || null, f.expected_feedback_date || null, f.evaluation_result || null, f.customer_comments || null]), `Sample moved to ${st}`)
  return (
    <Drawer title={`${s.code} · ${s.model_code}`} subtitle={<>{s.customer}{s.opp_title ? ` · ${s.opp_title}` : ''}</>} badge={<Badge>{s.status}</Badge>} onClose={close} width={680}
      footer={!closed && <>
        <button className="btn btn-outline" disabled={busy} onClick={() => run(() => q(`update crm.samples set courier=$2, tracking_number=$3, expected_feedback_date=$4, evaluation_result=$5, customer_comments=$6 where id=$1`, [id, f.courier || null, f.tracking_number || null, f.expected_feedback_date || null, f.evaluation_result || null, f.customer_comments || null]), 'Saved')}>Save details</button>
        {idx >= 4 && <><button className="btn btn-outline text-red-600" disabled={busy} onClick={() => advance('Rejected')}>Rejected</button><button className="btn btn-primary" disabled={busy} onClick={() => advance('Approved')}><Check size={15} />Approved</button></>}
        {nextStatus && idx < 5 && <button className="btn btn-primary" disabled={busy} onClick={() => advance(nextStatus)}>Move to {nextStatus}<ArrowRight size={15} /></button>}
      </>}>
      <div className="flex items-center gap-1 overflow-x-auto scroll-thin pb-2">
        {SAMPLE_FLOW.slice(0, 7).map((st, i) => (
          <div key={st} className="flex items-center gap-1 shrink-0">
            <span className={clsx('chip', i < idx || s.status === 'Approved' ? 'bg-[color:var(--color-brand-100)] text-[color:var(--color-brand-800)] dark:bg-[color:var(--color-brand-800)] dark:text-white' : i === idx ? 'bg-[color:var(--color-brand-700)] text-white' : 'surface-2 muted')}>{i === 6 && s.status === 'Rejected' ? 'Rejected' : st}</span>
            {i < 6 && <ArrowRight size={12} className="faint" />}</div>))}
      </div>
      <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
        {[['Product', `${s.model_code} — ${s.product}`], ['Quantity', num(s.quantity)], ['Requested', date(s.requested_at)], ['Dispatched', date(s.dispatch_date)], ['Received', date(s.received_date)], ['Sales executive', <UserCell id={s.owner_id} />]].map(([k, v]: any) => (
          <div key={k} className="flex justify-between gap-3 border-b bd pb-2"><dt className="muted">{k}</dt><dd className="ink font-semibold text-right">{v}</dd></div>))}
      </dl>
      {s.specification && <p className="mt-4 text-[13px] ink surface-2 rounded-xl p-3 border bd"><b>Specification:</b> {s.specification}</p>}
      <Section title="Dispatch and evaluation">
        <Field label="Courier"><input className="input" value={f.courier} disabled={closed} onChange={(e) => setF({ ...f, courier: e.target.value })} /></Field>
        <Field label="Tracking number"><input className="input" value={f.tracking_number} disabled={closed} onChange={(e) => setF({ ...f, tracking_number: e.target.value })} /></Field>
        <Field label="Expected feedback date"><input className="input" type="date" value={f.expected_feedback_date} disabled={closed} onChange={(e) => setF({ ...f, expected_feedback_date: e.target.value })} /></Field>
        <Field label="Evaluation result" hint={idx >= 4 && !closed ? 'Required before approving or rejecting' : undefined}><input className="input" value={f.evaluation_result} disabled={closed} onChange={(e) => setF({ ...f, evaluation_result: e.target.value })} /></Field>
        <Field label="Customer comments" className="sm:col-span-2"><textarea className="input" value={f.customer_comments} disabled={closed} onChange={(e) => setF({ ...f, customer_comments: e.target.value })} /></Field>
      </Section>
      {s.opportunity_id && <button className="btn btn-sm btn-outline" onClick={() => openDrawer(<OpportunityDrawer id={s.opportunity_id} />)}><ExternalLink size={14} />Open opportunity</button>}
    </Drawer>
  )
}
