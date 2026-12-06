// Administration: users and roles, permission matrix, master data, exchange rates,
// system settings (thresholds, ranking weights, lead distribution), audit trail,
// integration outbox, and sample-data reset. Every change goes through the same
// database rules and is audited.
import { useState } from 'react'
import clsx from 'clsx'
import { Check, KeyRound, Plus, RefreshCw, Save, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { q, REMOTE, resetDatabase } from '../db/client'
import { useApp, useAction, useQuery } from '../lib/app'
import { date, dateTime } from '../lib/format'
import { Avatar, Badge, Card, CatChip, DataTable, Drawer, Field, Modal, PageHeader, SkeletonRows, Tabs, UserCell, useConfirm } from '../components/ui'

export default function Admin() {
  const { can } = useApp()
  const tabs = [
    can('admin.users') && { key: 'users', label: 'Users' },
    can('admin.users') && { key: 'roles', label: 'Roles & permissions' },
    can('admin.masters') && { key: 'masters', label: 'Master data' },
    can('admin.masters') && { key: 'fx', label: 'Exchange rates' },
    can('admin.settings') && { key: 'settings', label: 'Settings' },
    can('audit.view') && { key: 'audit', label: 'Audit trail' },
    can('admin.settings') && { key: 'integrations', label: 'Integrations' },
    can('admin.settings') && { key: 'data', label: 'Sample data' },
  ].filter(Boolean) as { key: string; label: string }[]
  const [tab, setTab] = useState(tabs[0]?.key || 'audit')
  return (
    <div>
      <PageHeader title="Administration" subtitle="Users, access, masters and system settings. Every change is recorded in the audit trail." />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <div className="mt-5">
        {tab === 'users' && <Users />}
        {tab === 'roles' && <Roles />}
        {tab === 'masters' && <Masters />}
        {tab === 'fx' && <Rates />}
        {tab === 'settings' && <Settings />}
        {tab === 'audit' && <Audit />}
        {tab === 'integrations' && <Integrations />}
        {tab === 'data' && <SampleData />}
      </div>
    </div>
  )
}

function Users() {
  const { openDrawer } = useApp()
  const d = useQuery(() => q(`select u.id, u.full_name, u.email, u.title, u.role_code, r.name as role, u.manager_id, u.is_active, u.in_round_robin, u.approval_limit_pct::float, u.last_login_at, u.avatar_color, u.phone
    from crm.users u join crm.roles r on r.code = u.role_code order by r.sort, u.full_name`))
  return (
    <DataTable rows={d.data} loading={d.loading} error={d.error} exportName="Users" onRow={(r) => openDrawer(<UserForm id={r.id} />)}
      toolbar={<button className="btn btn-primary" onClick={() => openDrawer(<UserForm />)}><UserPlus size={15} />Add user</button>}
      columns={[
        { key: 'full_name', label: 'Name', render: (r) => <span className="inline-flex items-center gap-2.5"><Avatar name={r.full_name} color={r.avatar_color} size={28} /><span><b className="ink block">{r.full_name}</b><span className="text-[12px] muted">{r.email}</span></span></span>, value: (r) => `${r.full_name} ${r.email}` },
        { key: 'role', label: 'Role', render: (r) => <Badge tone={r.role_code === 'sales_exec' ? 'teal' : r.role_code === 'md' ? 'violet' : 'indigo'}>{r.role}</Badge> },
        { key: 'title', label: 'Title', hideBelow: 'md' },
        { key: 'manager_id', label: 'Reports to', render: (r) => (r.manager_id ? <UserCell id={r.manager_id} /> : '—'), hideBelow: 'lg' },
        { key: 'approval_limit_pct', label: 'Discount limit', num: true, render: (r) => `${r.approval_limit_pct}%` },
        { key: 'in_round_robin', label: 'Lead rotation', render: (r) => (r.role_code === 'sales_exec' ? (r.in_round_robin ? <Badge tone="green">In</Badge> : <Badge tone="slate">Out</Badge>) : '—') },
        { key: 'is_active', label: 'Status', render: (r) => (r.is_active ? <Badge tone="green">Active</Badge> : <Badge tone="slate">Deactivated</Badge>) },
        { key: 'last_login_at', label: 'Last sign-in', render: (r) => (r.last_login_at ? dateTime(r.last_login_at) : 'never'), hideBelow: 'lg' },
      ]} />
  )
}

function UserForm({ id }: { id?: string }) {
  const { openDrawer, allUsers, user } = useApp()
  const { run, busy } = useAction()
  const roles = useQuery(() => q(`select code, name from crm.roles order by sort`))
  const u = useQuery(() => (id ? q(`select id, full_name, email, title, role_code, manager_id, phone, is_active, in_round_robin, approval_limit_pct::float, avatar_color from crm.users where id = $1`, [id]).then((r) => r[0]) : Promise.resolve(null)), [id])
  const [v, setV] = useState<any>(null)
  const [pw, setPw] = useState('')
  const cur = v ?? u.data ?? { full_name: '', email: '', title: '', role_code: 'sales_exec', manager_id: '', phone: '', is_active: true, in_round_robin: true, approval_limit_pct: 5, avatar_color: '#0e7085' }
  const set = (k: string, val: any) => setV({ ...cur, [k]: val })
  const save = async () => {
    const ok = await run(async () => {
      const p = [cur.full_name, cur.email, cur.title || null, cur.role_code, cur.manager_id || null, cur.phone || null, cur.is_active, cur.in_round_robin, cur.approval_limit_pct, cur.avatar_color]
      const rid = id
        ? (await q(`update crm.users set full_name=$1, email=$2, title=$3, role_code=$4, manager_id=$5, phone=$6, is_active=$7, in_round_robin=$8, approval_limit_pct=$9, avatar_color=$10 where id=$11 returning id`, [...p, id]))[0]?.id
        : (await q(`insert into crm.users(full_name, email, title, role_code, manager_id, phone, is_active, in_round_robin, approval_limit_pct, avatar_color) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, p))[0]?.id
      if (pw) await q(`select crm.set_password($1, $2)`, [rid, pw])
      return rid
    }, id ? 'User updated' : 'User created')
    if (ok) openDrawer(null)
  }
  if (id && !u.data) return <Drawer title="User" onClose={() => openDrawer(null)}><SkeletonRows /></Drawer>
  return (
    <Drawer title={id ? cur.full_name : 'New user'} subtitle={id ? cur.email : 'Create a login for a colleague'} onClose={() => openDrawer(null)}
      footer={<><button className="btn btn-outline" onClick={() => openDrawer(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !cur.full_name || !cur.email || (!id && pw.length < 8)} onClick={save}><Save size={15} />Save</button></>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Full name" required><input className="input" value={cur.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
        <Field label="E-mail (login)" required><input className="input" type="email" value={cur.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Role" required><select className="input" value={cur.role_code} onChange={(e) => set('role_code', e.target.value)} disabled={id === user.id}>{roles.data?.map((r: any) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></Field>
        <Field label="Title"><input className="input" value={cur.title || ''} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Reports to"><select className="input" value={cur.manager_id || ''} onChange={(e) => set('manager_id', e.target.value)}><option value="">—</option>{allUsers.filter((x) => x.id !== id && x.role_code !== 'sales_exec').map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select></Field>
        <Field label="Phone"><input className="input" value={cur.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Discount approval limit (%)" hint="Quotations with a higher discount need manager approval"><input className="input" inputMode="decimal" value={cur.approval_limit_pct} onChange={(e) => set('approval_limit_pct', Number(e.target.value) || 0)} /></Field>
        <Field label="Avatar colour"><input className="input !p-1 h-10" type="color" value={cur.avatar_color} onChange={(e) => set('avatar_color', e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={cur.is_active} disabled={id === user.id} onChange={(e) => set('is_active', e.target.checked)} />Active (can sign in)</label>
        {cur.role_code === 'sales_exec' && <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={cur.in_round_robin} onChange={(e) => set('in_round_robin', e.target.checked)} />Receives auto-assigned leads</label>}
        <Field className="sm:col-span-2" label={id ? 'Set a new password' : 'Initial password'} required={!id} hint="At least 8 characters. Existing sessions of this user are signed out."><div className="relative"><KeyRound size={15} className="absolute left-3 top-1/2 -translate-y-1/2 faint" /><input className="input !pl-9" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div></Field>
      </div>
      <p className="text-[12.5px] muted mt-4">Deactivating a user keeps all their records and history. Reassign their open leads and opportunities from the Leads and Opportunities pages.</p>
    </Drawer>
  )
}

function Roles() {
  const { run } = useAction()
  const { user } = useApp()
  const d = useQuery(async () => {
    const [roles, perms, rp] = await Promise.all([q(`select code, name, description from crm.roles order by sort`), q(`select code, description from crm.permissions order by code`), q(`select role_code, permission_code from crm.role_permissions`)])
    return { roles, perms, set: new Set(rp.map((r: any) => `${r.role_code}|${r.permission_code}`)) }
  })
  if (!d.data) return <SkeletonRows />
  const toggle = (r: string, p: string, on: boolean) => run(() => (on ? q(`delete from crm.role_permissions where role_code = $1 and permission_code = $2`, [r, p]) : q(`insert into crm.role_permissions values ($1, $2)`, [r, p])), 'Permission updated')
  return (
    <Card title={<span className="flex items-center gap-2"><ShieldCheck size={16} />Permission matrix</span>} subtitle="Permissions are enforced by the database for every query, not only in the screens. Super Admin always has every permission.">
      <div className="overflow-x-auto scroll-thin">
        <table className="table text-[12.5px]">
          <thead><tr><th>Permission</th>{d.data.roles.map((r: any) => <th key={r.code} className="text-center whitespace-nowrap">{r.name}</th>)}</tr></thead>
          <tbody>{d.data.perms.map((p: any) => (
            <tr key={p.code}><td><b className="ink">{p.code}</b><div className="muted text-[11.5px]">{p.description}</div></td>
              {d.data!.roles.map((r: any) => { const on = d.data!.set.has(`${r.code}|${p.code}`); const fixed = r.code === 'super_admin' || (r.code === user.role_code && p.code === 'admin.users')
                return <td key={r.code} className="text-center"><button disabled={fixed} onClick={() => toggle(r.code, p.code, on)} aria-label={`${r.name}: ${p.code}`} className={clsx('h-6 w-6 rounded-md inline-grid place-items-center border transition-colors', on ? 'bg-[color:var(--color-brand-600)] border-transparent text-white' : 'bd hover:border-[color:var(--color-brand-400)]', fixed && 'opacity-50')}>{on && <Check size={14} />}</button></td> })}
            </tr>))}</tbody>
        </table>
      </div>
    </Card>
  )
}

function Masters() {
  const [m, setM] = useState('categories')
  return (
    <div className="grid lg:grid-cols-[220px_1fr] gap-4 items-start">
      <div className="card p-2">{[['companies', 'Group companies'], ['categories', 'Product categories'], ['families', 'Product families'], ['attributes', 'Product attributes'], ['stages', 'Pipeline stages'], ['sources', 'Lead sources']].map(([k, l]) => (
        <button key={k} onClick={() => setM(k)} className={clsx('w-full text-left px-3 py-2 rounded-lg text-[13.5px]', m === k ? 'bg-[color:var(--color-brand-50)] dark:bg-white/10 font-bold ink' : 'muted hover:bg-[color:var(--surface-2)]')}>{l}</button>))}</div>
      <div className="min-w-0">
        {m === 'companies' && <Simple title="Group companies" sql={`select id, code, name, short_name from crm.companies order by name`} table="companies" fields={[['code', 'Code'], ['name', 'Legal name'], ['short_name', 'Short name']]} />}
        {m === 'categories' && <Simple title="Product categories" sql={`select id, company_id, code, name, unit_label, color, sort from crm.product_categories order by sort`} table="product_categories" fields={[['code', 'Code'], ['name', 'Name'], ['unit_label', 'Unit'], ['color', 'Colour', 'color'], ['sort', 'Order', 'num']]} note="New categories need a group company and appear in every dashboard, target grid and filter automatically." />}
        {m === 'families' && <Simple title="Product families" sql={`select id, category_id, name, sort from crm.product_families order by category_id, sort`} table="product_families" fields={[['category_id', 'Category', 'cat'], ['name', 'Family'], ['sort', 'Order', 'num']]} />}
        {m === 'attributes' && <Simple title="Product attributes" sql={`select id, category_id, key, label, data_type, array_to_string(options, ', ') as options, is_analytic, sort from crm.attribute_definitions order by category_id, sort`} table="attribute_definitions" fields={[['category_id', 'Category', 'cat'], ['key', 'Key'], ['label', 'Label'], ['data_type', 'Type'], ['options', 'Options', 'array'], ['is_analytic', 'Used in demand analytics', 'bool'], ['sort', 'Order', 'num']]} note="Attributes drive the product form and the category dashboards' demand analytics (e.g. glove length, thickness, lining, size). Adding one needs no code change." />}
        {m === 'stages' && <Simple title="Opportunity pipeline stages" sql={`select id, category_id, name, seq, probability, stall_days, is_won, is_lost from crm.opportunity_stages order by category_id nulls first, seq`} table="opportunity_stages" fields={[['category_id', 'Category (blank = default)', 'cat'], ['name', 'Stage'], ['seq', 'Order', 'num'], ['probability', 'Probability %', 'num'], ['stall_days', 'Stalled after (days)', 'num'], ['is_won', 'Won', 'bool'], ['is_lost', 'Lost', 'bool']]} note="A category with its own stages (Medical Plastics uses an RFQ pipeline) uses those; others use the default pipeline. Probabilities drive the weighted forecast." />}
        {m === 'sources' && <Simple title="Lead sources" sql={`select id, name, channel, sort from crm.lead_sources order by sort`} table="lead_sources" fields={[['name', 'Source'], ['channel', 'Channel'], ['sort', 'Order', 'num']]} />}
      </div>
    </div>
  )
}

type FieldDef = [string, string, ('num' | 'cat' | 'color' | 'bool' | 'array')?]
function Simple({ title, sql, table, fields, note }: { title: string; sql: string; table: string; fields: FieldDef[]; note?: string }) {
  const { categories, companies } = useApp()
  const { run, busy } = useAction()
  const d = useQuery(() => q(sql), [sql])
  const [edit, setEdit] = useState<any>(null)
  const save = async () => {
    const cols = fields.map((f) => f[0]).concat(table === 'product_categories' ? ['company_id'] : [])
    const val = (k: string) => { const t = fields.find((f) => f[0] === k)?.[2]; const v = edit[k]; return t === 'num' ? Number(v) || 0 : t === 'bool' ? !!v : t === 'array' ? String(v || '').split(',').map((s) => s.trim()).filter(Boolean) : v === '' ? null : v }
    const ok = await run(() => edit.id
      ? q(`update crm.${table} set ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} where id = $${cols.length + 1}`, [...cols.map(val), edit.id])
      : q(`insert into crm.${table}(${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, cols.map(val)), 'Saved')
    if (ok) setEdit(null)
  }
  return (
    <>
      <DataTable rows={d.data} loading={d.loading} error={d.error} exportName={title} onRow={(r) => setEdit({ ...r })} pageSize={50}
        toolbar={<button className="btn btn-primary" onClick={() => setEdit(Object.fromEntries(fields.map((f) => [f[0], f[2] === 'bool' ? false : ''])))}><Plus size={15} />Add</button>}
        columns={fields.map(([k, l, t]) => ({ key: k, label: l, num: t === 'num', render: (r: any) => (t === 'cat' ? (r[k] ? <CatChip id={r[k]} /> : <span className="muted">Default (all)</span>) : t === 'color' ? <span className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded" style={{ background: r[k] }} />{r[k]}</span> : t === 'bool' ? (r[k] ? <Check size={15} className="text-emerald-600" /> : '') : r[k] ?? '—') }))} />
      {note && <p className="text-[12.5px] muted mt-2">{note}</p>}
      {edit && (
        <Modal title={`${edit.id ? 'Edit' : 'Add'} · ${title}`} onClose={() => setEdit(null)} footer={<><button className="btn btn-outline" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}><Save size={15} />Save</button></>}>
          <div className="grid gap-3">
            {table === 'product_categories' && <Field label="Group company" required><select className="input" value={edit.company_id || ''} onChange={(e) => setEdit({ ...edit, company_id: e.target.value })}><option value="">Select…</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
            {fields.map(([k, l, t]) => (
              <Field key={k} label={l}>
                {t === 'cat' ? <select className="input" value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}><option value="">{table === 'opportunity_stages' ? 'Default (all categories)' : 'Select…'}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  : t === 'bool' ? <input type="checkbox" checked={!!edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.checked })} />
                  : t === 'color' ? <input type="color" className="input !p-1 h-10" value={edit[k] || '#0e7085'} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
                  : k === 'data_type' ? <select className="input" value={edit[k] || 'text'} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}>{['text', 'number', 'select', 'multiselect', 'boolean'].map((x) => <option key={x}>{x}</option>)}</select>
                  : <input className="input" inputMode={t === 'num' ? 'decimal' : undefined} value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} placeholder={t === 'array' ? 'Comma separated' : undefined} />}
              </Field>))}
          </div>
        </Modal>)}
    </>
  )
}

function Rates() {
  const { run, busy } = useAction()
  const d = useQuery(() => q(`select r.id, r.currency, c.name, r.rate_to_inr::float, r.effective_from, r.effective_from = (select max(effective_from) from crm.exchange_rates x where x.currency = r.currency) as current from crm.exchange_rates r join crm.currencies c on c.code = r.currency order by r.currency, r.effective_from desc`))
  const [n, setN] = useState<any>(null)
  return (
    <>
      <DataTable rows={d.data} loading={d.loading} exportName="Exchange rates" pageSize={50} toolbar={<button className="btn btn-primary" onClick={() => setN({ currency: 'USD', rate: '', from: new Date().toISOString().slice(0, 10) })}><Plus size={15} />New rate</button>}
        columns={[{ key: 'currency', label: 'Currency', render: (r) => <b className="ink">{r.currency}</b> }, { key: 'name', label: 'Name' }, { key: 'rate_to_inr', label: '₹ per unit', num: true, render: (r) => r.rate_to_inr.toFixed(4) }, { key: 'effective_from', label: 'Effective from', render: (r) => date(r.effective_from) }, { key: 'current', label: '', render: (r) => (r.current ? <Badge tone="green">Current</Badge> : '') }]} />
      <p className="text-[12.5px] muted mt-2">Each sales order stores the rate on its order date, so historical revenue never changes when a new rate is added. Open pipeline is valued at the current rate.</p>
      {n && <Modal title="Add exchange rate" onClose={() => setN(null)} footer={<><button className="btn btn-outline" onClick={() => setN(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !(Number(n.rate) > 0)} onClick={async () => { if (await run(() => q(`insert into crm.exchange_rates(currency, rate_to_inr, effective_from) values ($1,$2,$3)`, [n.currency, Number(n.rate), n.from]), 'Rate added')) setN(null) }}>Save</button></>}>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Currency"><select className="input" value={n.currency} onChange={(e) => setN({ ...n, currency: e.target.value })}>{['USD', 'EUR', 'GBP', 'AED', 'AUD', 'SGD', 'JPY'].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="₹ per unit"><input className="input" inputMode="decimal" value={n.rate} onChange={(e) => setN({ ...n, rate: e.target.value })} /></Field>
          <Field label="Effective from"><input className="input" type="date" value={n.from} onChange={(e) => setN({ ...n, from: e.target.value })} /></Field>
        </div>
      </Modal>}
    </>
  )
}

const SETTING_LABELS: Record<string, string> = {
  fy_start_month: 'Financial year start month', reporting_currency: 'Reporting currency', home_country: 'Home country', lead_distribution: 'Lead distribution method', lead_sla_hours: 'Lead first-response SLA (hours)',
  high_value_threshold_inr: 'High-value opportunity threshold (₹)', quote_approval_value_inr: 'Quotation approval above (₹)', target_alert_pct: 'Target alert below (% of pro-rata)', stalled_days: 'Stalled after (days)',
  dormant_days: 'Dormant after (days without order)', followup_compliance_min: 'Minimum follow-up compliance (%)', email_notifications: 'E-mail notifications', webhooks_enabled: 'Integration webhooks',
}
function Settings() {
  const { run, busy } = useAction()
  const d = useQuery(() => q(`select key, value, description from crm.app_settings order by key`))
  const [edits, setEdits] = useState<Record<string, any>>({})
  if (!d.data) return <SkeletonRows />
  const get = (k: string) => (k in edits ? edits[k] : d.data!.find((r: any) => r.key === k)?.value)
  const weights = get('ranking_weights') || {}
  const wSum = Object.values(weights).reduce((a: number, b: any) => a + Number(b || 0), 0)
  const save = async () => {
    if (wSum !== 100) return
    const ok = await run(async () => { for (const [k, v] of Object.entries(edits)) await q(`update crm.app_settings set value = $2::jsonb where key = $1`, [k, JSON.stringify(v)]) }, 'Settings saved')
    if (ok) setEdits({})
  }
  return (
    <div className="grid xl:grid-cols-2 gap-4">
      <Card title="Business rules and thresholds" subtitle="Used by alerts, approvals, lead distribution and dashboards">
        <div className="grid sm:grid-cols-2 gap-3">
          {d.data.filter((r: any) => r.key !== 'ranking_weights').map((r: any) => { const v = get(r.key)
            return <Field key={r.key} label={SETTING_LABELS[r.key] || r.key} hint={r.description}>
              {typeof v === 'boolean' ? <select className="input" value={String(v)} onChange={(e) => setEdits({ ...edits, [r.key]: e.target.value === 'true' })}><option value="true">On</option><option value="false">Off</option></select>
                : r.key === 'lead_distribution' ? <select className="input" value={v} onChange={(e) => setEdits({ ...edits, [r.key]: e.target.value })}><option value="round_robin">Round robin</option><option value="load_balanced">Load balanced (fewest open leads)</option></select>
                : <input className="input" value={v ?? ''} inputMode={typeof v === 'number' ? 'decimal' : undefined} onChange={(e) => setEdits({ ...edits, [r.key]: typeof v === 'number' ? Number(e.target.value) || 0 : e.target.value })} />}
            </Field> })}
        </div>
      </Card>
      <Card title="Executive ranking weights" subtitle="How the team ranking score is built. Lead volume is deliberately not a factor. Must total 100."
        actions={<button className="btn btn-primary" disabled={busy || !Object.keys(edits).length || wSum !== 100} onClick={save}><Save size={15} />Save settings</button>}>
        <div className="space-y-3">{Object.entries(weights).map(([k, v]) => (
          <div key={k} className="flex items-center gap-3">
            <span className="w-48 text-[13.5px] font-semibold ink capitalize">{k.replace('_', ' ')}</span>
            <input type="range" min={0} max={60} value={Number(v)} onChange={(e) => setEdits({ ...edits, ranking_weights: { ...weights, [k]: Number(e.target.value) } })} className="flex-1 accent-[color:var(--color-brand-600)]" aria-label={k} />
            <span className="w-10 text-right font-bold ink">{String(v)}</span>
          </div>))}
          <div className={clsx('text-[13px] font-bold', wSum === 100 ? 'text-emerald-600' : 'text-red-600')}>Total {wSum} {wSum !== 100 && '(must equal 100 to save)'}</div>
        </div>
      </Card>
    </div>
  )
}

function Audit() {
  const d = useQuery(() => q(`select id, table_name, record_id, action, changed, user_id, at from crm.audit_log order by at desc limit 1000`))
  return (
    <DataTable rows={d.data} loading={d.loading} error={d.error} exportName="Audit trail" pageSize={30} initialSort={{ key: 'at', dir: 'desc' }}
      columns={[{ key: 'at', label: 'When', render: (r) => dateTime(r.at) }, { key: 'user_id', label: 'User', render: (r) => (r.user_id ? <UserCell id={r.user_id} /> : <span className="muted">system</span>) },
        { key: 'action', label: 'Action', render: (r) => <Badge tone={r.action === 'DELETE' ? 'red' : r.action === 'INSERT' ? 'green' : 'sky'}>{r.action}</Badge> }, { key: 'table_name', label: 'Record type' },
        { key: 'changed', label: 'Changes', value: (r) => JSON.stringify(r.changed), render: (r) => <code className="text-[11.5px] muted line-clamp-2 break-all">{summarise(r.changed)}</code> }]} />
  )
}
const summarise = (c: any) => { if (!c) return ''; const o = typeof c === 'string' ? JSON.parse(c) : c; return Object.entries(o).slice(0, 6).map(([k, v]: any) => `${k}: ${v && typeof v === 'object' && 'old' in v ? `${v.old ?? '∅'} → ${v.new ?? '∅'}` : typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') }

function Integrations() {
  const d = useQuery(() => q(`select id, event_type, target, status, created_at, payload from crm.integration_outbox order by id desc limit 300`))
  return (
    <div className="grid gap-4">
      <div className="grid md:grid-cols-3 gap-4">
        {[['ERP (SAP Business One / Tally / custom)', 'Won orders, customers and products are queued as events for the ERP. Sales orders carry an ERP reference field for the round trip.'], ['WhatsApp Business / e-mail', 'Follow-up reminders and quotation e-mails are ready to send through an e-mail or WhatsApp provider once credentials are configured.'], ['Website, IndiaMART, TradeIndia', 'Enquiry webhooks create leads with source tagging, duplicate check and automatic assignment.']].map(([t, b]) => (
          <Card key={t} title={t}><p className="text-[13px] muted">{b}</p><Badge tone="amber">Needs credentials</Badge></Card>))}
      </div>
      <Card title="Integration outbox" subtitle="Events the CRM has produced for other systems. With webhooks enabled in Settings, a delivery worker sends these.">
        <DataTable rows={d.data} loading={d.loading} exportName="Integration outbox" pageSize={20} columns={[{ key: 'id', label: '#', num: true }, { key: 'event_type', label: 'Event', render: (r) => <b className="ink">{r.event_type}</b> }, { key: 'target', label: 'Target' }, { key: 'status', label: 'Status', render: (r) => <Badge tone={r.status === 'sent' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{r.status}</Badge> }, { key: 'created_at', label: 'Created', render: (r) => dateTime(r.created_at) }, { key: 'payload', label: 'Payload', value: (r) => JSON.stringify(r.payload), render: (r) => <code className="text-[11px] muted line-clamp-1 break-all">{JSON.stringify(r.payload)}</code> }]} />
      </Card>
    </div>
  )
}

function SampleData() {
  const { confirm, node } = useConfirm()
  const [busy, setBusy] = useState('')
  const stats = useQuery(() => q(`select (select count(*) from crm.customers where is_sample)::int c, (select count(*) from crm.leads where is_sample)::int l, (select count(*) from crm.opportunities where is_sample)::int o, (select count(*) from crm.sales_orders where is_sample)::int s`).then((r) => r[0]))
  const reset = async () => {
    if (!(await confirm('Reset sample data?', 'This deletes everything in this browser, including records you added, and regenerates the sample data. It cannot be undone.', 'Reset', true))) return
    setBusy('Starting…')
    await resetDatabase((m) => setBusy(m))
    location.reload()
  }
  return (
    <Card title="Sample data" subtitle={REMOTE ? 'Every sample record is flagged is_sample so it can be removed before go-live. The shared database cannot be reset from here.' : 'This demo runs a full PostgreSQL database inside your browser. Every sample record is flagged is_sample so it can be removed before go-live.'}>
      {stats.data && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">{[['Customers', stats.data.c], ['Leads', stats.data.l], ['Opportunities', stats.data.o], ['Sales orders', stats.data.s]].map(([l, v]) => <div key={l} className="surface-2 rounded-xl p-3"><div className="text-[12px] muted">{l}</div><div className="text-[20px] font-extrabold ink">{v}</div></div>)}</div>}
      {!REMOTE && <button className="btn btn-danger" disabled={!!busy} onClick={reset}>{busy ? <RefreshCw size={15} className="animate-spin" /> : <Trash2 size={15} />}{busy || 'Reset and regenerate sample data'}</button>}
      {node}
    </Card>
  )
}
