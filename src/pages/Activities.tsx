import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { CalendarDays, Check, ChevronLeft, ChevronRight, ListTodo, Plus } from 'lucide-react'
import { q } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { date, localISO, pct, time } from '../lib/format'
import { Badge, Card, Empty, Kpi, PageHeader, Segmented, SkeletonRows, UserCell } from '../components/ui'
import { ActivityForm } from '../components/forms'

export default function Activities({ initialView = 'planner' }: { initialView?: 'planner' | 'calendar' }) {
  const { user, execs, openDrawer, can } = useApp()
  const [view, setView] = useState<'planner' | 'calendar'>(initialView)
  const [who, setWho] = useState(user.role_code === 'sales_exec' ? user.id : 'all')
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const d = useQuery(() => q(`select a.id, a.activity_type, a.subject, a.due_at, a.completed_at, a.outcome, a.owner_id,
      coalesce(o.title, c.legal_name, l.company_name) as link, coalesce(o.code, c.code, l.code) as link_code
    from crm.activities a left join crm.opportunities o on o.id = a.opportunity_id left join crm.customers c on c.id = a.customer_id left join crm.leads l on l.id = a.lead_id
    where ($1::uuid is null or a.owner_id = $1) and (a.completed_at is null or a.completed_at > now() - interval '120 days' or a.due_at > now() - interval '120 days')
    order by a.due_at`, [who === 'all' ? null : who]), [who])
  const { run } = useAction()
  const all = d.data || []
  const now = new Date(); const today = localISO()
  const open = all.filter((a: any) => !a.completed_at)
  const overdue = open.filter((a: any) => new Date(a.due_at) < now && localISO(new Date(a.due_at)) < today)
  const todays = all.filter((a: any) => localISO(new Date(a.due_at)) === today)
  const upcoming = open.filter((a: any) => localISO(new Date(a.due_at)) > today && new Date(a.due_at) < new Date(Date.now() + 8 * 864e5))
  const done30 = all.filter((a: any) => a.completed_at && new Date(a.completed_at) > new Date(Date.now() - 30 * 864e5))
  const due30 = all.filter((a: any) => new Date(a.due_at) > new Date(Date.now() - 30 * 864e5) && new Date(a.due_at) < now)
  const onTime = due30.filter((a: any) => a.completed_at && new Date(a.completed_at).getTime() - new Date(a.due_at).getTime() < 864e5).length
  const complete = (a: any) => run(() => q(`update crm.activities set completed_at = now() where id = $1`, [a.id]), 'Marked as done')
  return <>
    <PageHeader title="Activities & follow-ups" subtitle="Your day at a glance: overdue first, then today, then the week ahead."
      actions={<>
        <Segmented value={view} onChange={setView} options={[{ key: 'planner', label: <span className="inline-flex items-center gap-1.5"><ListTodo size={14} />Planner</span> }, { key: 'calendar', label: <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} />Calendar</span> }]} />
        {user.role_code !== 'sales_exec' && <select className="input !h-9 !w-auto" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Executive"><option value="all">Whole team</option><option value={user.id}>Me</option>{execs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>}
        {can('opportunities.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<ActivityForm onClose={() => openDrawer(null)} />)}><Plus size={16} />Log / schedule</button>}
      </>} />
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <Kpi label="Overdue follow-ups" value={overdue.length} tone={overdue.length ? 'bad' : undefined} loading={!d.data} />
      <Kpi label="Due today" value={todays.filter((a: any) => !a.completed_at).length} tone="warn" loading={!d.data} />
      <Kpi label="Completed in 30 days" value={done30.length} loading={!d.data} />
      <Kpi label="Follow-up compliance" value={pct(due30.length ? (onTime / due30.length) * 100 : 100)} sub="done within a day of due, last 30 days" loading={!d.data} progress={due30.length ? (onTime / due30.length) * 100 : 100} />
    </div>
    {!d.data ? <SkeletonRows n={8} /> : view === 'planner' ? (
      <div className="grid lg:grid-cols-3 gap-4">
        <Col title="Overdue" tone="red" items={overdue} onDone={complete} who={who} />
        <Col title="Today" tone="amber" items={todays} onDone={complete} who={who} />
        <Col title="Next 7 days" tone="sky" items={upcoming} onDone={complete} who={who} />
      </div>
    ) : <Calendar month={month} setMonth={setMonth} items={all} />}
  </>
}

function Col({ title, tone, items, onDone, who }: { title: string; tone: string; items: any[]; onDone: (a: any) => void; who: string }) {
  const { openDrawer } = useApp()
  return (
    <Card title={<span className="flex items-center gap-2">{title}<Badge tone={tone}>{items.length}</Badge></span>} bodyClass="!px-2">
      {!items.length ? <Empty title="Nothing here" text={title === 'Overdue' ? 'No overdue follow-ups. Well done.' : undefined} /> : (
        <ul className="space-y-1 max-h-[62vh] overflow-y-auto scroll-thin">
          {items.map((a) => (
            <li key={a.id} className={clsx('group flex gap-3 items-start px-3 py-2.5 rounded-xl hover:bg-[color:var(--color-brand-50)]/70 dark:hover:bg-white/5', a.completed_at && 'opacity-60')}>
              <button className={clsx('mt-0.5 h-5 w-5 rounded-md border-2 grid place-items-center shrink-0 transition-colors', a.completed_at ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[color:var(--border)] hover:border-emerald-500')}
                disabled={!!a.completed_at} onClick={() => onDone(a)} aria-label="Mark done">{a.completed_at && <Check size={13} />}</button>
              <button className="text-left min-w-0 flex-1" onClick={() => openDrawer(<ActivityForm id={a.id} onClose={() => openDrawer(null)} />)}>
                <div className={clsx('text-[13px] font-semibold ink', a.completed_at && 'line-through')}>{a.subject}</div>
                <div className="text-[12px] muted truncate">{a.activity_type} · {a.link}</div>
                <div className="text-[11.5px] faint mt-0.5">{title === 'Today' ? time(a.due_at) : date(a.due_at)}{who === 'all' && <> · <UserCell id={a.owner_id} /></>}</div>
              </button>
            </li>))}
        </ul>)}
    </Card>
  )
}

function Calendar({ month, setMonth, items }: { month: Date; setMonth: (d: Date) => void; items: any[] }) {
  const { openDrawer } = useApp()
  const start = new Date(month); start.setDate(1 - ((month.getDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  const byDay = useMemo(() => { const m: Record<string, any[]> = {}; for (const a of items) { const k = localISO(new Date(a.due_at)); (m[k] ??= []).push(a) } return m }, [items])
  const today = localISO()
  return (
    <div className="card overflow-hidden rise">
      <div className="flex items-center justify-between px-4 py-3 border-b bd">
        <div className="font-extrabold ink text-[16px]">{month.toLocaleString('en-IN', { month: 'long', year: 'numeric' })}</div>
        <div className="flex gap-1"><button className="btn btn-sm btn-outline" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft size={15} /></button>
          <button className="btn btn-sm btn-outline" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }}>Today</button>
          <button className="btn btn-sm btn-outline" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight size={15} /></button></div>
      </div>
      <div className="grid grid-cols-7 text-[11.5px] font-bold muted border-b bd">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="px-2 py-2">{d}</div>)}</div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const k = localISO(d), list = byDay[k] || [], inM = d.getMonth() === month.getMonth()
          return (
            <div key={k} className={clsx('min-h-[104px] border-b border-r bd p-1.5', !inM && 'bg-[color:var(--border)]/20')}>
              <div className={clsx('text-[12px] font-bold mb-1 h-6 w-6 grid place-items-center rounded-full', k === today ? 'bg-[color:var(--color-brand-700)] text-white' : inM ? 'ink' : 'faint')}>{d.getDate()}</div>
              <div className="space-y-0.5">
                {list.slice(0, 3).map((a) => (
                  <button key={a.id} onClick={() => openDrawer(<ActivityForm id={a.id} onClose={() => openDrawer(null)} />)} title={`${a.subject} · ${a.link}`}
                    className={clsx('w-full text-left truncate rounded px-1.5 py-0.5 text-[11px] font-semibold', a.completed_at ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : new Date(a.due_at) < new Date() ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-[color:var(--color-brand-500)]/10 text-[color:var(--color-brand-800)] dark:text-[color:var(--color-brand-200)]')}>
                    {time(a.due_at)} {a.subject}</button>))}
                {list.length > 3 && <div className="text-[11px] muted px-1">+{list.length - 3} more</div>}
              </div>
            </div>)
        })}
      </div>
    </div>
  )
}
