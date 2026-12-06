// Sales targets (rules 2 and 3): the MD sets a monthly target for every executive in
// every category. Quarters and the financial year are always the sum of the months
// (computed, never typed). Every save needs a reason and is written to the revision
// history by a database trigger.
import { Fragment, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Copy, History, Lock, Percent, Save, Undo2 } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useAction, useQuery } from '../lib/app'
import { fyStart } from '../lib/period'
import { dateTime, inr, localISO, num } from '../lib/format'
import { Avatar, Badge, Card, DataTable, Field, Modal, PageHeader, Segmented, SkeletonRows, UserCell, CatChip, shortCat } from '../components/ui'

const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']
const LAKH = 1e5
type Key = string // user|cat|month_start

export default function Targets() {
  const { can, execs, categories, user } = useApp()
  const { run, busy } = useAction()
  const editable = can('targets.manage')
  const thisFy = fyStart().getFullYear()
  const [fy, setFy] = useState(thisFy)
  const [view, setView] = useState<'target' | 'achieved'>('target')
  const [edits, setEdits] = useState<Record<Key, number>>({})
  const [saveOpen, setSaveOpen] = useState(false)
  const [upliftOpen, setUpliftOpen] = useState(false)
  const months = useMemo(() => MONTHS.map((_, i) => localISO(new Date(fy, 3 + i, 1))), [fy])
  const d = useQuery(async () => {
    const [t, a, rev] = await Promise.all([
      q(`select user_id, category_id, to_char(month_start, 'YYYY-MM-DD') as m, amount_inr::float as v from crm.sales_targets where month_start between $1 and $2`, [months[0], months[11]]),
      q(`select user_id, category_id, to_char(date_trunc('month', order_date), 'YYYY-MM-DD') as m, sum(revenue_inr)::float as v from crm.v_revenue where order_date between $1 and ($2::date + interval '1 month - 1 day') group by 1, 2, 3`, [months[0], months[11]]),
      q(`select r.id, r.user_id, r.category_id, to_char(r.month_start, 'YYYY-MM-DD') as month_start, r.old_amount::float, r.new_amount::float, r.reason, r.changed_by, r.changed_at
           from crm.target_revisions r where r.month_start between $1 and $2 order by r.changed_at desc limit 400`, [months[0], months[11]]),
    ])
    const map = (rows: any[]) => Object.fromEntries(rows.map((r) => [`${r.user_id}|${r.category_id}|${r.m}`, r.v]))
    return { t: map(t), a: map(a), rev }
  }, [fy])
  useEffect(() => setEdits({}), [fy])

  const people = editable || can('targets.view') || can('records.view_all') ? execs : execs.filter((e) => e.id === user.id)
  const base = d.data?.t || {}
  const val = (k: Key) => (view === 'achieved' ? d.data?.a[k] || 0 : k in edits ? edits[k] : base[k] || 0)
  const cellSum = (u: string | null, c: string | null, ms: string[]) => people.filter((p) => !u || p.id === u).reduce((s, p) => s + categories.filter((x) => !c || x.id === c).reduce((s2, x) => s2 + ms.reduce((s3, m) => s3 + val(`${p.id}|${x.id}|${m}`), 0), 0), 0)
  const quarters = [months.slice(0, 3), months.slice(3, 6), months.slice(6, 9), months.slice(9, 12)]
  const dirty = Object.entries(edits).filter(([k, v]) => (base[k] || 0) !== v)
  const setCell = (k: Key, lakh: string) => setEdits((e) => ({ ...e, [k]: Math.max(0, Math.round((Number(lakh) || 0) * LAKH)) }))
  const copyAcross = (u: string, c: string) => { const v = val(`${u}|${c}|${months[0]}`); setEdits((e) => ({ ...e, ...Object.fromEntries(months.map((m) => [`${u}|${c}|${m}`, v])) })) }
  const locked = (m: string) => m < localISO(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)) // months more than one month in the past

  return (
    <div>
      <PageHeader title="Sales targets" subtitle={<>Monthly targets per executive and product category, {editable ? 'set by you' : 'set by the Managing Director'}. Quarters and the year are the sum of the months. Values in ₹ lakh.</>}
        actions={<>
          <Segmented options={[{ key: 'target', label: 'Targets' }, { key: 'achieved', label: 'Achieved' }]} value={view} onChange={(v) => setView(v)} />
          <select className="input !h-10 !w-auto font-semibold" value={fy} onChange={(e) => setFy(Number(e.target.value))} aria-label="Financial year">
            {[thisFy - 1, thisFy, thisFy + 1].map((y) => <option key={y} value={y}>FY {y}-{String(y + 1).slice(2)}</option>)}
          </select>
          {editable && view === 'target' && <>
            <button className="btn btn-outline" onClick={() => setUpliftOpen(true)}><Percent size={15} />Copy previous year</button>
            <button className="btn btn-outline" disabled={!dirty.length} onClick={() => setEdits({})}><Undo2 size={15} />Discard</button>
            <button className="btn btn-primary" disabled={!dirty.length || busy} onClick={() => setSaveOpen(true)}><Save size={15} />Save {dirty.length ? `${dirty.length} change${dirty.length > 1 ? 's' : ''}` : ''}</button>
          </>}
          {!editable && <Badge tone="slate"><Lock size={12} className="inline mr-1" />Read only</Badge>}
        </>} />

      {!d.data ? <SkeletonRows n={10} h={40} /> : <>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
          {[{ l: `FY ${fy}-${String(fy + 1).slice(2)} total`, v: cellSum(null, null, months) }, ...quarters.map((qq, i) => ({ l: `Q${i + 1} (${MONTHS[i * 3]}–${MONTHS[i * 3 + 2]})`, v: cellSum(null, null, qq) }))].map((k) => (
            <div key={k.l} className="card rise p-4"><div className="text-[12px] muted font-semibold">{view === 'achieved' ? 'Achieved · ' : ''}{k.l}</div><div className="text-[22px] font-extrabold ink mt-1">{inr(k.v)}</div></div>))}
        </div>
        <div className="card rise overflow-hidden">
          <div className="overflow-x-auto scroll-thin">
            <table className="table text-[12.5px] min-w-[1400px]">
              <thead><tr>
                <th className="sticky left-0 z-10 bg-[color:var(--surface)] min-w-[200px]">Executive / category</th>
                {months.map((m, i) => <th key={m} className="num">{MONTHS[i]}</th>)}
                {quarters.map((_, i) => <th key={i} className="num bg-[color:var(--surface-2)]">Q{i + 1}</th>)}
                <th className="num bg-[color:var(--color-brand-50)] dark:bg-white/5">FY</th>
              </tr></thead>
              <tbody>
                {people.map((p) => (
                  <Fragment key={p.id}>
                    {categories.map((c, ci) => (
                      <tr key={c.id}>
                        <td className="sticky left-0 z-10 bg-[color:var(--surface)]">
                          {ci === 0 && <div className="flex items-center gap-2 font-bold ink mb-1"><Avatar name={p.full_name} color={p.avatar_color} size={22} />{p.full_name}</div>}
                          <div className="flex items-center justify-between gap-2 pl-7"><CatChip id={c.id} />
                            {editable && view === 'target' && <button className="btn btn-ghost !h-6 !px-1.5" title="Copy April to every month" aria-label="Copy April to every month" onClick={() => copyAcross(p.id, c.id)}><Copy size={12} /></button>}</div>
                        </td>
                        {months.map((m) => { const k = `${p.id}|${c.id}|${m}`; const changed = k in edits && edits[k] !== (base[k] || 0)
                          return <td key={m} className="num !py-1">{editable && view === 'target' && !locked(m)
                            ? <CellInput value={val(k)} changed={changed} label={`${p.full_name} ${shortCat(c.name)} ${m}`} onCommit={(v) => setCell(k, v)} />
                            : <span className={clsx(view === 'achieved' && base[k] && val(k) >= base[k] ? 'text-emerald-600 font-bold' : '')} title={view === 'achieved' ? `Target ${inr(base[k] || 0)}` : undefined}>{num(val(k) / LAKH, 1)}</span>}</td> })}
                        {quarters.map((qq, i) => <td key={i} className="num font-semibold bg-[color:var(--surface-2)]">{num(cellSum(p.id, c.id, qq) / LAKH, 1)}</td>)}
                        <td className="num font-extrabold ink bg-[color:var(--color-brand-50)] dark:bg-white/5">{num(cellSum(p.id, c.id, months) / LAKH, 1)}</td>
                      </tr>))}
                    <tr className="border-b-2 bd">
                      <td className="sticky left-0 z-10 bg-[color:var(--surface)] pl-9 font-bold muted">{p.full_name.split(' ')[0]} total</td>
                      {months.map((m) => <td key={m} className="num font-bold">{num(cellSum(p.id, null, [m]) / LAKH, 1)}</td>)}
                      {quarters.map((qq, i) => <td key={i} className="num font-bold bg-[color:var(--surface-2)]">{num(cellSum(p.id, null, qq) / LAKH, 1)}</td>)}
                      <td className="num font-extrabold ink bg-[color:var(--color-brand-50)] dark:bg-white/5">{num(cellSum(p.id, null, months) / LAKH, 1)}</td>
                    </tr>
                  </Fragment>))}
                {categories.map((c) => (
                  <tr key={c.id} className="bg-[color:var(--surface-2)]">
                    <td className="sticky left-0 z-10 bg-[color:var(--surface-2)] font-bold"><CatChip id={c.id} /> <span className="muted text-[11.5px]">all executives</span></td>
                    {months.map((m) => <td key={m} className="num font-semibold">{num(cellSum(null, c.id, [m]) / LAKH, 1)}</td>)}
                    {quarters.map((qq, i) => <td key={i} className="num font-bold">{num(cellSum(null, c.id, qq) / LAKH, 1)}</td>)}
                    <td className="num font-extrabold ink">{num(cellSum(null, c.id, months) / LAKH, 1)}</td>
                  </tr>))}
                <tr className="bg-[color:var(--color-brand-50)] dark:bg-white/5">
                  <td className="sticky left-0 z-10 bg-[color:var(--color-brand-50)] dark:bg-[#0d2a30] font-extrabold ink">Group total</td>
                  {months.map((m) => <td key={m} className="num font-bold ink">{num(cellSum(null, null, [m]) / LAKH, 1)}</td>)}
                  {quarters.map((qq, i) => <td key={i} className="num font-extrabold ink">{num(cellSum(null, null, qq) / LAKH, 1)}</td>)}
                  <td className="num font-extrabold ink">{num(cellSum(null, null, months) / LAKH, 1)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        {editable && <p className="text-[12px] muted mt-2">Months that ended more than a month ago are locked here to protect historical comparisons; the database still records any change made through an authorised import.</p>}

        <Card className="mt-6" title={<span className="flex items-center gap-2"><History size={16} />Revision history</span>} subtitle="Every change to a target, with who made it, when and why. Written by the database and cannot be edited.">
          <DataTable rows={d.data.rev} pageSize={12} exportName={`Target revisions FY${fy}`} initialSort={{ key: 'changed_at', dir: 'desc' }} columns={[
            { key: 'changed_at', label: 'When', render: (r: any) => dateTime(r.changed_at) },
            { key: 'user_id', label: 'Executive', render: (r: any) => <UserCell id={r.user_id} /> },
            { key: 'category_id', label: 'Category', render: (r: any) => <CatChip id={r.category_id} /> },
            { key: 'month_start', label: 'Month', render: (r: any) => new Date(r.month_start).toLocaleString('en-IN', { month: 'short', year: 'numeric' }) },
            { key: 'old_amount', label: 'From', money: true, render: (r: any) => (r.old_amount == null ? <span className="muted">new</span> : inr(r.old_amount)) },
            { key: 'new_amount', label: 'To', money: true, render: (r: any) => (r.new_amount == null ? <span className="muted">removed</span> : <b className="ink">{inr(r.new_amount)}</b>) },
            { key: 'reason', label: 'Reason' },
            { key: 'changed_by', label: 'Changed by', render: (r: any) => <UserCell id={r.changed_by} /> },
          ]} />
        </Card>
      </>}

      {saveOpen && <SaveModal n={dirty.length} total={dirty.reduce((s, [k, v]) => s + v - (base[k] || 0), 0)} busy={busy} onClose={() => setSaveOpen(false)} onSave={async (reason) => {
        const rows = dirty.map(([k, v]) => { const [user_id, category_id, month_start] = k.split('|'); return { user_id, category_id, month_start, amount_inr: v } })
        const ok = await run(() => q(`select crm.save_targets($1::jsonb, $2)`, [JSON.stringify(rows), reason]), `${rows.length} target${rows.length > 1 ? 's' : ''} saved with revision history`)
        if (ok) { setEdits({}); setSaveOpen(false) }
      }} />}
      {upliftOpen && <UpliftModal fy={fy} onClose={() => setUpliftOpen(false)} onApply={async (pctUp) => {
        const prev = await q(`select user_id, category_id, to_char(month_start + interval '1 year', 'YYYY-MM-DD') as m, amount_inr::float as v from crm.sales_targets where month_start between $1::date - interval '1 year' and $2::date - interval '1 year'`, [months[0], months[11]])
        setEdits((e) => ({ ...e, ...Object.fromEntries(prev.map((r: any) => [`${r.user_id}|${r.category_id}|${r.m}`, Math.round((r.v * (1 + pctUp / 100)) / 1000) * 1000])) }))
        setUpliftOpen(false)
      }} />}
    </div>
  )
}

function SaveModal({ n, total, busy, onClose, onSave }: { n: number; total: number; busy: boolean; onClose: () => void; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <Modal title="Save target changes" onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!reason.trim() || busy} onClick={() => onSave(reason.trim())}><Save size={15} />Save</button></>}>
      <p className="text-[14px] muted mb-3">{n} monthly target{n > 1 ? 's' : ''} will change, a net change of <b className="ink">{total >= 0 ? '+' : ''}{inr(total)}</b>. The reason is stored with each revision.</p>
      <Field label="Reason for this change" required><textarea className="input !h-24 py-2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual plan approved by the board; Q3 revision after new OEM contract" autoFocus /></Field>
    </Modal>
  )
}
function UpliftModal({ fy, onClose, onApply }: { fy: number; onClose: () => void; onApply: (pct: number) => void }) {
  const [p, setP] = useState('10')
  return (
    <Modal title="Copy previous year's targets" onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => onApply(Number(p) || 0)}>Fill grid</button></>}>
      <p className="text-[14px] muted mb-3">Fills FY {fy}-{String(fy + 1).slice(2)} with FY {fy - 1}-{String(fy).slice(2)} targets, month by month, adjusted by the growth below. Nothing is saved until you press Save.</p>
      <Field label="Growth over last year (%)"><input className="input" inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} /></Field>
    </Modal>
  )
}

function CellInput({ value, changed, label, onCommit }: { value: number; changed: boolean; label: string; onCommit: (lakh: string) => void }) {
  const fmt = (v: number) => (v / LAKH).toFixed(v % 1e4 ? 2 : v % LAKH ? 1 : 0)
  const [draft, setDraft] = useState<string | null>(null)
  return <input className={clsx('input !h-8 !px-1.5 text-right w-[72px] tabular-nums', changed && '!border-amber-400 !bg-amber-50 dark:!bg-amber-500/10')} inputMode="decimal" aria-label={label}
    value={draft ?? fmt(value)} onFocus={(e) => { setDraft(fmt(value)); requestAnimationFrame(() => e.target.select()) }} onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
    onBlur={() => { if (draft != null && draft !== fmt(value)) onCommit(draft); setDraft(null) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}
