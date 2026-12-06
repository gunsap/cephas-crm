import { useEffect, useMemo, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, FileText, Inbox, Search, X } from 'lucide-react'
import { initials } from '../lib/format'
import { toExcel, toPdf, type Col } from '../lib/exporter'
import { useApp } from '../lib/app'

export function PageHeader({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[26px] leading-tight font-extrabold tracking-[-0.02em] ink text-balance">{title}</h1>
        {subtitle && <p className="mt-1 muted text-[14px]">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Card({ title, subtitle, actions, children, className, bodyClass, onClick }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; onClick?: () => void }) {
  return (
    <section className={clsx('card rise', onClick && 'cursor-pointer hover:shadow-md transition-shadow', className)} onClick={onClick}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0"><h3 className="font-bold text-[14.5px] ink">{title}</h3>{subtitle && <p className="text-[12.5px] muted mt-0.5">{subtitle}</p>}</div>
          {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={clsx('px-5 pb-5', title || actions ? 'pt-3' : 'pt-5', bodyClass)}>{children}</div>
    </section>
  )
}

export function Kpi({ label, value, sub, delta, deltaLabel, onClick, icon, tone, loading, progress }: {
  label: string; value: ReactNode; sub?: ReactNode; delta?: number | null; deltaLabel?: string; onClick?: () => void; icon?: ReactNode; tone?: 'good' | 'warn' | 'bad'; loading?: boolean; progress?: number
}) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={clsx('card rise text-left p-4 group relative overflow-hidden disabled:cursor-default', onClick && 'hover:border-[color:var(--color-brand-400)] transition-colors')}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold muted truncate">{label}</span>
        {icon && <span className="faint group-hover:text-[color:var(--color-brand-600)] transition-colors">{icon}</span>}
      </div>
      {loading ? <div className="skeleton h-7 w-28 mt-2" /> : (
        <div className={clsx('mt-1.5 text-[24px] leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap',
          tone === 'bad' ? 'text-[#c0362c]' : tone === 'warn' ? 'text-[#b45309]' : 'ink')}>{value}</div>
      )}
      <div className="mt-2 flex items-center gap-2 text-[12px] min-h-[18px]">
        {delta != null && isFinite(delta) && (
          <span className={clsx('inline-flex items-center font-bold', delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#c0362c] dark:text-red-400')}>
            {delta >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(delta).toFixed(1)}%
          </span>
        )}
        {(deltaLabel || sub) && <span className="muted truncate">{deltaLabel ?? sub}</span>}
      </div>
      {progress != null && (
        <div className="mt-2.5 h-1.5 rounded-full bg-[color:var(--border)] overflow-hidden">
          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, progress)}%`, background: progress >= 100 ? '#059669' : progress >= 75 ? 'var(--color-brand-500)' : progress >= 50 ? '#d97706' : '#dc2626' }} />
        </div>
      )}
    </button>
  )
}

const STATUS: Record<string, string> = {
  // leads
  New: 'sky', Assigned: 'indigo', Contacted: 'cyan', Engaged: 'teal', Qualified: 'emerald', Nurturing: 'amber', Converted: 'green', Disqualified: 'slate',
  // quotations
  Draft: 'slate', 'Internal Review': 'sky', 'Approval Pending': 'amber', Approved: 'teal', Sent: 'indigo', Negotiation: 'violet', Accepted: 'green', Rejected: 'red', Expired: 'slate', Superseded: 'slate',
  // orders
  'PO Received': 'sky', 'Order Confirmation': 'indigo', 'Production Coordination': 'violet', 'Ready for Dispatch': 'amber', Dispatched: 'cyan', Delivered: 'teal', Closed: 'green', Cancelled: 'red',
  // samples
  Requested: 'sky', Preparation: 'violet', Received: 'teal', 'Evaluation Pending': 'amber',
  // general
  Won: 'green', Lost: 'red', Open: 'sky', Active: 'green', Prospect: 'sky', Dormant: 'amber', Inactive: 'slate', Planned: 'sky', Completed: 'green',
  Hot: 'red', High: 'amber', Medium: 'sky', Low: 'slate', Strategic: 'violet', Key: 'indigo', Growth: 'teal', Standard: 'slate', Overdue: 'red', Today: 'amber', Upcoming: 'sky', Done: 'green',
}
const TONE: Record<string, string> = {
  sky: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/25',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/25',
  cyan: 'bg-cyan-50 text-cyan-800 ring-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-300 dark:ring-cyan-500/25',
  teal: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-500/25',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25',
  green: 'bg-green-50 text-green-700 ring-green-200 dark:bg-green-500/10 dark:text-green-300 dark:ring-green-500/25',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/25',
  red: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/25',
  slate: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-500/25',
}
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const t = tone || STATUS[String(children)] || 'slate'
  return <span className={clsx('chip ring-1 ring-inset', TONE[t])}>{children}</span>
}

export function CatChip({ id, name }: { id?: string | null; name?: string }) {
  const { categories } = useApp()
  const c = categories.find((x) => x.id === id || x.name === name)
  if (!c) return <span className="muted">—</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold whitespace-nowrap">
      <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />{shortCat(c.name)}
    </span>
  )
}
export const shortCat = (n: string) => n.replace('Industrial Safety ', '').replace('Medical Plastics & Components', 'Medical Plastics')

export function Avatar({ name, color, size = 28 }: { name: string; color?: string; size?: number }) {
  return (
    <span className="inline-grid place-items-center rounded-full text-white font-bold shrink-0 select-none"
      style={{ width: size, height: size, fontSize: size * 0.38, background: color || '#1f3550' }} title={name}>{initials(name || '?')}</span>
  )
}
export function UserCell({ id, name }: { id?: string | null; name?: string }) {
  const { allUsers } = useApp()
  const u = allUsers.find((x) => x.id === id)
  const n = u?.full_name || name || '—'
  return <span className="inline-flex items-center gap-2 whitespace-nowrap"><Avatar name={n} color={u?.avatar_color} size={22} /><span className="truncate">{n}</span></span>
}

export function Progress({ value, className, height = 6 }: { value: number; className?: string; height?: number }) {
  const v = Math.max(0, Math.min(100, value || 0))
  return (
    <div className={clsx('rounded-full bg-[color:var(--border)] overflow-hidden', className)} style={{ height }}>
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${v}%`, background: value >= 100 ? '#059669' : value >= 75 ? 'var(--color-brand-500)' : value >= 50 ? '#d97706' : '#dc2626' }} />
    </div>
  )
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="py-12 px-4 text-center fade">
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-[color:var(--color-brand-50)] text-[color:var(--color-brand-600)] dark:bg-white/5">{icon || <Inbox size={22} />}</div>
      <div className="font-bold ink">{title}</div>
      {text && <p className="mt-1 muted text-[13px] max-w-sm mx-auto">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-[13px] text-red-800 dark:bg-red-500/10 dark:border-red-500/30 dark:text-red-200 flex items-start gap-3">
      <AlertTriangle size={18} className="shrink-0 mt-0.5" />
      <div className="flex-1"><div className="font-bold">Could not load this data</div><div className="mt-0.5">{error}</div></div>
      {onRetry && <button className="btn btn-sm btn-outline" onClick={onRetry}>Retry</button>}
    </div>
  )
}
export function SkeletonRows({ n = 6, h = 38 }: { n?: number; h?: number }) {
  return <div className="space-y-2">{Array.from({ length: n }).map((_, i) => <div key={i} className="skeleton" style={{ height: h, opacity: 1 - i * 0.1 }} />)}</div>
}

export function Drawer({ title, subtitle, onClose, children, footer, width = 640, badge }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; badge?: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-[#0a1633]/35 backdrop-blur-[2px] fade" onClick={onClose} />
      <div className="relative h-full w-full surface shadow-2xl slidein flex flex-col border-l bd" style={{ maxWidth: width }}>
        <header className="flex items-start justify-between gap-3 px-6 py-4 border-b bd">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap"><h2 className="text-[18px] font-extrabold ink truncate">{title}</h2>{badge}</div>
            {subtitle && <div className="text-[13px] muted mt-0.5">{subtitle}</div>}
          </div>
          <button className="btn btn-ghost btn-sm !px-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="flex-1 overflow-y-auto scroll-thin px-6 py-5">{children}</div>
        {footer && <footer className="px-6 py-3.5 border-t bd flex flex-wrap items-center justify-end gap-2 surface-2">{footer}</footer>}
      </div>
    </div>
  )
}

export function Modal({ title, onClose, children, footer, width = 480 }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-[#0a1633]/45 backdrop-blur-[2px] fade" onClick={onClose} />
      <div className="relative w-full card rise !rounded-2xl" style={{ maxWidth: width }}>
        <header className="flex items-center justify-between px-5 pt-4"><h3 className="font-extrabold text-[16px] ink">{title}</h3>
          <button className="btn btn-ghost btn-sm !px-2" onClick={onClose} aria-label="Close"><X size={17} /></button></header>
        <div className="px-5 py-4">{children}</div>
        {footer && <footer className="px-5 pb-4 flex justify-end gap-2">{footer}</footer>}
      </div>
    </div>
  )
}

export function Field({ label, required, error, hint, children, className }: { label: string; required?: boolean; error?: string | null; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="label">{label}{required && <span className="text-red-600"> *</span>}</span>
      {children}
      {error ? <span className="mt-1 block text-[12px] text-red-600">{error}</span> : hint ? <span className="mt-1 block text-[12px] faint">{hint}</span> : null}
    </label>
  )
}

export function Tabs({ tabs, value, onChange }: { tabs: { key: string; label: ReactNode; count?: number }[]; value: string; onChange: (k: string) => void }) {
  return (
    <div className="flex gap-1 border-b bd overflow-x-auto scroll-thin" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={clsx('px-3 py-2.5 text-[13px] font-semibold whitespace-nowrap border-b-2 -mb-px transition-colors',
            value === t.key ? 'border-[color:var(--color-brand-600)] text-[color:var(--color-brand-700)] dark:text-[color:var(--color-brand-200)]' : 'border-transparent muted hover:text-[color:var(--ink)]')}>
          {t.label}{t.count != null && <span className="ml-1.5 faint font-bold">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Segmented<T extends string>({ options, value, onChange, size = 'md' }: { options: { key: T; label: ReactNode }[]; value: T; onChange: (k: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-[10px] border bd p-0.5 surface">
      {options.map((o) => (
        <button key={o.key} onClick={() => onChange(o.key)}
          className={clsx('rounded-[8px] px-3 font-semibold transition-colors whitespace-nowrap', size === 'sm' ? 'h-7 text-[12px]' : 'h-8 text-[13px]',
            value === o.key ? 'bg-[color:var(--color-brand-700)] text-white shadow-sm' : 'muted hover:text-[color:var(--ink)]')}>{o.label}</button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- data table
export type Column<T> = {
  key: string; label: string; render?: (r: T) => ReactNode; value?: (r: T) => any; align?: 'right' | 'left'; width?: number | string
  money?: boolean; num?: boolean; sortable?: boolean; hideBelow?: 'sm' | 'md' | 'lg'; exportable?: boolean
}
export function DataTable<T extends Record<string, any>>({ columns, rows, loading, error, onRow, search = true, exportName, toolbar, pageSize = 25, initialSort, empty, dense, rowKey = 'id', rowClass }: {
  columns: Column<T>[]; rows: T[] | undefined; loading?: boolean; error?: string | null; onRow?: (r: T) => void; search?: boolean; exportName?: string
  toolbar?: ReactNode; pageSize?: number; initialSort?: { key: string; dir: 'asc' | 'desc' }; empty?: ReactNode; dense?: boolean; rowKey?: string; rowClass?: (r: T) => string
}) {
  const { can, toast } = useApp()
  const [term, setTerm] = useState('')
  const [sort, setSort] = useState(initialSort || null)
  const [page, setPage] = useState(0)
  useEffect(() => setPage(0), [term, rows])
  const val = (c: Column<T>, r: T) => (c.value ? c.value(r) : r[c.key])
  const filtered = useMemo(() => {
    let out = rows || []
    if (term.trim()) {
      const t = term.toLowerCase()
      out = out.filter((r) => columns.some((c) => String(val(c, r) ?? '').toLowerCase().includes(t)))
    }
    if (sort) {
      const c = columns.find((x) => x.key === sort.key)
      if (c) out = [...out].sort((a, b) => {
        const x = val(c, a), y = val(c, b)
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true })
        return sort.dir === 'asc' ? r : -r
      })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, term, sort, columns])
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const view = filtered.slice(page * pageSize, page * pageSize + pageSize)
  const exportCols: Col[] = columns.filter((c) => c.exportable !== false).map((c) => ({ key: c.key, label: c.label, money: c.money, num: c.num }))
  const exportRows = () => filtered.map((r) => Object.fromEntries(columns.map((c) => [c.key, val(c, r)])))
  const doExport = async (kind: 'xlsx' | 'pdf') => {
    try { kind === 'xlsx' ? await toExcel(exportName!, exportCols, exportRows()) : await toPdf(exportName!, exportCols, exportRows(), `${filtered.length} records`); toast(`${kind === 'xlsx' ? 'Excel' : 'PDF'} file ready`) }
    catch (e: any) { toast(e?.message || 'Export was cancelled', 'info') }
  }
  const hide = (c: Column<T>) => c.hideBelow === 'sm' ? 'hidden sm:table-cell' : c.hideBelow === 'md' ? 'hidden md:table-cell' : c.hideBelow === 'lg' ? 'hidden lg:table-cell' : ''
  return (
    <div className="card overflow-hidden rise">
      {(search || toolbar || exportName) && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b bd">
          {search && (
            <div className="relative w-full sm:w-72">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 faint" />
              <input className="input !h-9 !pl-9" placeholder="Search in this list…" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search table" />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 flex-1">{toolbar}</div>
          <span className="text-[12px] faint whitespace-nowrap">{loading ? 'Loading…' : `${filtered.length.toLocaleString('en-IN')} records`}</span>
          {exportName && can('reports.export') && (
            <div className="flex gap-1">
              <button className="btn btn-sm btn-outline" onClick={() => doExport('xlsx')} disabled={!filtered.length}><Download size={14} />Excel</button>
              <button className="btn btn-sm btn-outline" onClick={() => doExport('pdf')} disabled={!filtered.length}><FileText size={14} />PDF</button>
            </div>
          )}
        </div>
      )}
      {error ? <div className="p-4"><ErrorBox error={error} /></div> : loading && !rows ? <div className="p-4"><SkeletonRows /></div> : !filtered.length ? (
        empty || <Empty title={term ? 'No matching records' : 'Nothing here yet'} text={term ? 'Try a different search term or clear the filters.' : undefined} />
      ) : (
        <div className="overflow-x-auto scroll-thin max-h-[calc(100vh-260px)] min-h-[200px]">
          <table className="table">
            <thead><tr>{columns.map((c) => (
              <th key={c.key} className={clsx(c.align === 'right' || c.money || c.num ? 'num' : '', hide(c), c.sortable !== false && 'cursor-pointer select-none hover:text-[color:var(--ink)]')} style={{ width: c.width }}
                onClick={() => c.sortable !== false && setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: c.money || c.num ? 'desc' : 'asc' }))}>
                <span className="inline-flex items-center gap-1">{c.label}{sort?.key === c.key && (sort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}</span>
              </th>))}</tr></thead>
            <tbody>{view.map((r, i) => (
              <tr key={r[rowKey] ?? i} onClick={() => onRow?.(r)} className={clsx(onRow && 'cursor-pointer', rowClass?.(r))}>
                {columns.map((c) => <td key={c.key} className={clsx(c.align === 'right' || c.money || c.num ? 'num' : '', hide(c), dense && '!py-2')}>{c.render ? c.render(r) : (val(c, r) ?? '—')}</td>)}
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between px-4 py-2.5 border-t bd text-[12.5px] muted">
          <span>Page {page + 1} of {pages}</span>
          <div className="flex gap-1">
            <button className="btn btn-sm btn-outline" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft size={14} /></button>
            <button className="btn btn-sm btn-outline" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight size={14} /></button>
          </div>
        </div>
      )}
    </div>
  )
}

// Confirmation dialog (native confirm() is unavailable in sandboxed frames)
export function useConfirm() {
  const [state, setState] = useState<{ title: string; text: string; ok: string; danger?: boolean; resolve: (v: boolean) => void } | null>(null)
  const confirm = (title: string, text: string, ok = 'Confirm', danger = false) => new Promise<boolean>((resolve) => setState({ title, text, ok, danger, resolve }))
  const node = state && (
    <Modal title={state.title} onClose={() => { state.resolve(false); setState(null) }}
      footer={<><button className="btn btn-outline" onClick={() => { state.resolve(false); setState(null) }}>Cancel</button>
        <button className={clsx('btn', state.danger ? 'btn-danger' : 'btn-primary')} onClick={() => { state.resolve(true); setState(null) }}>{state.ok}</button></>}>
      <p className="muted text-[14px]">{state.text}</p>
    </Modal>
  )
  return { confirm, node }
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div><div className="text-[12px] muted font-semibold">{label}</div><div className="text-[15px] font-bold ink mt-0.5">{value}</div>{sub && <div className="text-[12px] faint">{sub}</div>}</div>
}

export function SampleBadge() {
  return <span className="chip bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30" title="Generated sample data, not real business records">Sample data</span>
}
