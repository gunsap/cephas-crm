import { useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import * as XLSX from 'xlsx'
import { Columns3, Download, Flame, List, Plus, Upload } from 'lucide-react'
import { one, q, tx } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { date, inr, money, pct } from '../lib/format'
import { saveFile } from '../lib/exporter'
import { Badge, CatChip, DataTable, Drawer, Kpi, PageHeader, Segmented, UserCell, type Column } from '../components/ui'
import { LEAD_STATUSES, LeadDrawer, LeadForm, ScoreRing, COUNTRIES } from '../components/forms'

export default function Leads() {
  const { scopeCategories, openDrawer, can, user, execs, allUsers } = useApp()
  const [view, setView] = useState<'table' | 'kanban'>('table')
  const [status, setStatus] = useState('open')
  const [owner, setOwner] = useState('all')
  const [source, setSource] = useState('all')
  const d = useQuery(async () => {
    const rows = await q(`select l.id, l.code, l.company_name, l.contact_person, l.country, l.city, l.category_id, l.status, l.priority, l.score, l.owner_id, l.est_value, l.currency,
        round(coalesce(l.est_value,0) * crm.fx(l.currency, current_date)) as value_inr, s.name as source, l.created_at, l.first_contacted_at, l.expected_close, l.is_sample,
        extract(day from now() - l.created_at)::int as age, (l.first_contacted_at is null and l.status in ('New','Assigned') and l.created_at < now() - make_interval(hours => (crm.setting('lead_sla_hours'))::int)) as sla_breach
      from crm.leads l join crm.lead_sources s on s.id = l.source_id
      where ($1::uuid[] is null or l.category_id = any($1)) order by l.created_at desc`, [scopeCategories])
    return rows
  }, [scopeCategories])
  const sources = useMemo(() => [...new Set((d.data || []).map((r: any) => r.source))].sort(), [d.data])
  const rows = useMemo(() => (d.data || []).filter((r: any) =>
    (status === 'all' || (status === 'open' ? !['Converted', 'Disqualified'].includes(r.status) : status === 'sla' ? r.sla_breach : r.status === status)) &&
    (owner === 'all' || r.owner_id === owner) && (source === 'all' || r.source === source)), [d.data, status, owner, source])
  const all = d.data || []
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0)
  const k = {
    open: all.filter((r: any) => !['Converted', 'Disqualified'].includes(r.status)).length,
    newMonth: all.filter((r: any) => new Date(r.created_at) >= monthStart).length,
    qualified: all.filter((r: any) => r.status === 'Qualified').length,
    sla: all.filter((r: any) => r.sla_breach).length,
    conv: pctOf(all.filter((r: any) => r.status === 'Converted').length, all.filter((r: any) => ['Converted', 'Disqualified'].includes(r.status)).length),
    value: all.filter((r: any) => !['Converted', 'Disqualified'].includes(r.status)).reduce((s: number, r: any) => s + Number(r.value_inr), 0),
  }
  const cols: Column<any>[] = [
    { key: 'code', label: 'Lead', render: (r) => <div><div className="font-bold ink">{r.company_name}</div><div className="text-[12px] muted">{r.code} · {r.contact_person}</div></div>, value: (r) => `${r.company_name} ${r.code}` },
    { key: 'category_id', label: 'Category', render: (r) => <CatChip id={r.category_id} />, value: (r) => r.category_id, hideBelow: 'md' },
    { key: 'country', label: 'Location', value: (r) => [r.city, r.country].filter(Boolean).join(', '), hideBelow: 'lg' },
    { key: 'source', label: 'Source', hideBelow: 'lg' },
    { key: 'status', label: 'Status', render: (r) => <span className="inline-flex items-center gap-1.5"><Badge>{r.status}</Badge>{r.sla_breach && <Badge tone="red">SLA</Badge>}</span> },
    { key: 'score', label: 'Score', num: true, render: (r) => <span className="inline-flex items-center gap-1.5 justify-end"><ScoreRing v={r.score} size={18} />{r.score}</span> },
    { key: 'value_inr', label: 'Est. value', money: true, render: (r) => money(r.est_value, r.currency, true) },
    { key: 'age', label: 'Age', num: true, render: (r) => <span className={clsx(r.age > 45 && !['Converted', 'Disqualified'].includes(r.status) && 'text-amber-600 font-bold')}>{r.age} d</span> },
    { key: 'owner_id', label: 'Executive', render: (r) => <UserCell id={r.owner_id} />, value: (r) => allUsers.find((u) => u.id === r.owner_id)?.full_name, hideBelow: 'md' },
    { key: 'created_at', label: 'Created', value: (r) => r.created_at?.slice(0, 10), render: (r) => date(r.created_at), hideBelow: 'lg' },
  ]
  const toolbar = (
    <>
      <select className="input !h-9 !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
        <option value="open">Open leads</option><option value="all">All statuses</option><option value="sla">Not contacted within SLA</option>{LEAD_STATUSES.map((s) => <option key={s}>{s}</option>)}
      </select>
      <select className="input !h-9 !w-auto" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source filter"><option value="all">All sources</option>{sources.map((s) => <option key={s}>{s}</option>)}</select>
      {user.role_code !== 'sales_exec' && <select className="input !h-9 !w-auto" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Executive filter"><option value="all">All executives</option>{execs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>}
    </>
  )
  return (
    <>
      <PageHeader title="Leads" subtitle="Every enquiry, from first contact to conversion. Scores and ageing update automatically."
        actions={<>
          <Segmented value={view} onChange={setView} options={[{ key: 'table', label: <span className="inline-flex items-center gap-1.5"><List size={14} />Table</span> }, { key: 'kanban', label: <span className="inline-flex items-center gap-1.5"><Columns3 size={14} />Board</span> }]} />
          {can('leads.import') && <button className="btn btn-outline" onClick={() => openDrawer(<ImportLeads onClose={() => openDrawer(null)} />)}><Upload size={15} />Import Excel</button>}
          {can('leads.create') && <button className="btn btn-primary" onClick={() => openDrawer(<LeadForm onClose={() => openDrawer(null)} onSaved={(id) => setTimeout(() => openDrawer(<LeadDrawer id={id} />), 50)} />)}><Plus size={16} />New lead</button>}
        </>} />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        <Kpi label="Open leads" value={k.open} loading={d.loading && !d.data} onClick={() => setStatus('open')} />
        <Kpi label="New this month" value={k.newMonth} loading={d.loading && !d.data} />
        <Kpi label="Qualified" value={k.qualified} onClick={() => setStatus('Qualified')} loading={d.loading && !d.data} />
        <Kpi label="Missed first-contact SLA" value={k.sla} tone={k.sla ? 'bad' : undefined} onClick={() => setStatus('sla')} loading={d.loading && !d.data} />
        <Kpi label="Conversion rate" value={pct(k.conv)} sub="converted ÷ closed leads" loading={d.loading && !d.data} />
        <Kpi label="Open lead value" value={inr(k.value)} loading={d.loading && !d.data} />
      </div>
      {view === 'table' ? (
        <DataTable columns={cols} rows={rows} loading={d.loading} error={d.error} onRow={(r) => openDrawer(<LeadDrawer id={r.id} />)} toolbar={toolbar} exportName="Leads" initialSort={{ key: 'created_at', dir: 'desc' }} />
      ) : (
        <>
          <div className="card px-4 py-3 mb-3 flex flex-wrap gap-2 items-center">{toolbar}<span className="text-[12px] muted ml-auto">Drag a card to change its status. The database enforces the allowed lead lifecycle.</span></div>
          <LeadBoard rows={rows} />
        </>
      )}
    </>
  )
}
const pctOf = (a: number, b: number) => (b ? (a / b) * 100 : 0)

function LeadBoard({ rows }: { rows: any[] }) {
  const { openDrawer } = useApp()
  const { run } = useAction()
  const [over, setOver] = useState<string | null>(null)
  const drag = useRef<any>(null)
  const cols = ['New', 'Assigned', 'Contacted', 'Engaged', 'Qualified', 'Nurturing']
  return (
    <div className="flex gap-3 overflow-x-auto scroll-thin pb-3">
      {cols.map((c) => {
        const items = rows.filter((r) => r.status === c)
        return (
          <div key={c} className={clsx('w-[272px] shrink-0 rounded-2xl p-2 transition-colors', over === c ? 'bg-[color:var(--color-brand-100)] dark:bg-white/10' : 'bg-[color:var(--border)]/40')}
            onDragOver={(e) => { e.preventDefault(); setOver(c) }} onDragLeave={() => setOver(null)}
            onDrop={async () => { setOver(null); const r = drag.current; if (r && r.status !== c) await run(() => q(`update crm.leads set status = $2 where id = $1`, [r.id, c]), `${r.company_name} moved to ${c}`) }}>
            <div className="flex items-center justify-between px-2 py-1.5"><span className="font-bold ink text-[13px]">{c}</span><span className="text-[12px] muted font-bold">{items.length}</span></div>
            <div className="space-y-2 max-h-[64vh] overflow-y-auto scroll-thin pr-0.5">
              {items.slice(0, 60).map((r) => (
                <div key={r.id} draggable onDragStart={() => (drag.current = r)} onClick={() => openDrawer(<LeadDrawer id={r.id} />)}
                  className="card !rounded-xl p-3 cursor-grab active:cursor-grabbing hover:border-[color:var(--color-brand-400)] transition-colors">
                  <div className="flex items-start justify-between gap-2"><div className="font-bold ink text-[13px] leading-snug">{r.company_name}</div><ScoreRing v={r.score} size={20} /></div>
                  <div className="text-[12px] muted mt-0.5">{r.code} · {r.country}</div>
                  <div className="mt-2 flex items-center justify-between"><CatChip id={r.category_id} /><span className="text-[12px] font-bold ink">{money(r.est_value, r.currency, true)}</span></div>
                  <div className="mt-2 flex items-center justify-between"><UserCell id={r.owner_id} />{r.priority === 'Hot' ? <Flame size={14} className="text-red-500" /> : <span className="text-[11.5px] faint">{r.age} d</span>}</div>
                </div>))}
              {items.length > 60 && <div className="text-center text-[12px] muted py-2">+{items.length - 60} more in table view</div>}
              {!items.length && <div className="text-center text-[12px] faint py-6">Drop leads here</div>}
            </div>
          </div>)
      })}
    </div>
  )
}

// ---------------------------------------------------------------- Excel bulk import with validation
const TEMPLATE = ['Company Name', 'Contact Person', 'Designation', 'Email', 'Mobile', 'Country', 'State', 'City', 'Product Category', 'Interested Products', 'Estimated Quantity', 'Estimated Value', 'Currency', 'Lead Source', 'Priority', 'Assigned Executive Email', 'Description']
function ImportLeads({ onClose }: { onClose: () => void }) {
  const { categories, allUsers, toast, bump } = useApp()
  const [rows, setRows] = useState<any[] | null>(null)
  const [busy, setBusy] = useState(false)
  const sources = useQuery(() => q(`select id, name from crm.lead_sources`), [])
  const template = async () => {
    const ws = XLSX.utils.aoa_to_sheet([TEMPLATE, ['Example Safety Supplies Pvt Ltd', 'Ravi Kumar', 'Purchase Manager', 'ravi@example.com', '+91 98400 00000', 'India', 'Tamil Nadu', 'Chennai', 'Industrial Safety Gloves', 'CHEM-15', 12000, 1700000, 'INR', 'IndiaMART', 'High', '', 'Annual requirement']])
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Leads')
    await saveFile('Lead_import_template.xlsx', new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })]))
  }
  const read = async (file: File) => {
    const wb = XLSX.read(await file.arrayBuffer())
    const data: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })
    const out = []
    for (const [i, r] of data.slice(0, 2000).entries()) {
      const errs: string[] = []
      const cat = categories.find((c) => c.name.toLowerCase() === String(r['Product Category']).toLowerCase().trim() || c.code.toLowerCase() === String(r['Product Category']).toLowerCase().trim())
      const src = sources.data!.find((s: any) => s.name.toLowerCase() === String(r['Lead Source']).toLowerCase().trim())
      const ex = r['Assigned Executive Email'] ? allUsers.find((u: any) => (u as any).email === r['Assigned Executive Email']) : null
      if (!String(r['Company Name']).trim()) errs.push('Company name missing')
      if (!String(r['Contact Person']).trim()) errs.push('Contact person missing')
      if (!cat) errs.push('Unknown product category')
      if (!src) errs.push('Unknown lead source')
      if (r['Email'] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r['Email'])) errs.push('Invalid e-mail')
      if (!r['Email'] && !r['Mobile']) errs.push('E-mail or mobile required')
      if (!COUNTRIES.includes(String(r['Country']).trim()) && !String(r['Country']).trim()) errs.push('Country missing')
      let dup = null
      if (!errs.length) { const dd = await q(`select * from crm.find_duplicates($1, $2, $3, null) limit 1`, [r['Company Name'], r['Email'] || null, r['Mobile'] ? String(r['Mobile']) : null]); if (dd[0] && dd[0].similarity > 0.7) dup = `${dd[0].code} (${dd[0].owner_name})` }
      out.push({ n: i + 2, raw: r, cat, src, ex, errs, dup, include: !errs.length && !dup })
    }
    setRows(out)
  }
  const doImport = async () => {
    const ok = rows!.filter((r) => r.include)
    setBusy(true)
    try {
      const n = await tx(async (t) => {
        for (const r of ok) {
          const owner = r.ex?.id || (await t.query(`select crm.next_lead_owner() id`))[0].id
          const x = r.raw
          await t.query(`insert into crm.leads(company_name, contact_person, designation, email, mobile, country, state, city, category_id, interested_products, est_quantity, est_value, currency, source_id, priority, owner_id, description)
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, [x['Company Name'], x['Contact Person'], x['Designation'] || null, x['Email'] || null, x['Mobile'] ? String(x['Mobile']) : null, x['Country'] || 'India', x['State'] || null, x['City'] || null,
            r.cat.id, x['Interested Products'] || null, x['Estimated Quantity'] || null, x['Estimated Value'] || null, x['Currency'] || 'INR', r.src.id, ['Low', 'Medium', 'High', 'Hot'].includes(x['Priority']) ? x['Priority'] : 'Medium', owner, x['Description'] || null])
        }
        return ok.length
      })
      toast(`${n} leads imported and distributed`); bump(); onClose()
    } catch (e: any) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const good = rows?.filter((r) => r.include).length || 0
  return (
    <Drawer title="Import leads from Excel" subtitle="Rows are validated, checked for duplicates and auto-assigned by round-robin when no executive is given." onClose={onClose} width={900}
      footer={<><button className="btn btn-outline mr-auto" onClick={template}><Download size={15} />Download template</button><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!good || busy} onClick={doImport}>{busy ? 'Importing…' : `Import ${good} leads`}</button></>}>
      <label className="block rounded-2xl border-2 border-dashed bd p-8 text-center cursor-pointer hover:border-[color:var(--color-brand-400)] transition-colors">
        <Upload className="mx-auto muted" /><div className="mt-2 font-bold ink">Choose an .xlsx or .csv file</div><div className="text-[12.5px] muted">Columns: {TEMPLATE.join(', ')}</div>
        <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      </label>
      {rows && (
        <div className="mt-5">
          <div className="flex gap-3 text-[13px] mb-2"><Badge tone="green">{good} ready</Badge><Badge tone="amber">{rows.filter((r) => r.dup).length} possible duplicates</Badge><Badge tone="red">{rows.filter((r) => r.errs.length).length} with errors</Badge></div>
          <div className="rounded-xl border bd overflow-auto max-h-[50vh] scroll-thin">
            <table className="table"><thead><tr><th /><th>Row</th><th>Company</th><th>Category</th><th>Source</th><th>Executive</th><th>Check</th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={i}><td><input type="checkbox" className="accent-[#b8481a]" disabled={!!r.errs.length} checked={r.include} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} /></td>
                  <td className="muted">{r.n}</td><td className="font-semibold">{r.raw['Company Name']}</td><td>{r.cat?.name || '—'}</td><td>{r.src?.name || '—'}</td><td>{r.ex?.full_name || <span className="muted">Auto-assign</span>}</td>
                  <td>{r.errs.length ? <span className="text-red-600 text-[12px]">{r.errs.join('; ')}</span> : r.dup ? <span className="text-amber-600 text-[12px]">Duplicate of {r.dup}</span> : <span className="text-emerald-600 text-[12px] font-bold">OK</span>}</td></tr>))}</tbody></table>
          </div>
        </div>)}
    </Drawer>
  )
}
