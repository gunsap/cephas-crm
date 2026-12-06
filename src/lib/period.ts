import { localISO } from './format'

export type PeriodKey = 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter' | 'fytd' | 'last_fy' | 'custom'
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'this_month', label: 'This month' }, { key: 'last_month', label: 'Previous month' },
  { key: 'this_quarter', label: 'This quarter' }, { key: 'last_quarter', label: 'Previous quarter' },
  { key: 'fytd', label: 'Financial year to date' }, { key: 'last_fy', label: 'Previous financial year' },
  { key: 'custom', label: 'Custom range' },
]
const d = (y: number, m: number, day = 1) => localISO(new Date(y, m, day))
export function fyStart(dt = new Date()) { return dt.getMonth() >= 3 ? new Date(dt.getFullYear(), 3, 1) : new Date(dt.getFullYear() - 1, 3, 1) }
export function fyLabel(dt = new Date()) { const s = fyStart(dt).getFullYear(); return `FY ${s}-${String(s + 1).slice(2)}` }
export function quarterOf(dt = new Date()) { return Math.floor(((dt.getMonth() + 9) % 12) / 3) + 1 }

export function resolvePeriod(key: PeriodKey, custom?: { from: string; to: string }) {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth()
  const qStartMonth = m - ((m + 9) % 12) % 3
  switch (key) {
    case 'this_month': return { from: d(y, m), to: localISO(now), label: now.toLocaleString('en-IN', { month: 'long', year: 'numeric' }) }
    case 'last_month': return { from: d(y, m - 1), to: d(y, m, 0), label: new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' }) }
    case 'this_quarter': return { from: d(y, qStartMonth), to: localISO(now), label: `Q${quarterOf(now)} ${fyLabel(now)}` }
    case 'last_quarter': { const s = new Date(y, qStartMonth - 3, 1); return { from: localISO(s), to: d(y, qStartMonth, 0), label: `Q${quarterOf(s)} ${fyLabel(s)}` } }
    case 'fytd': { const s = fyStart(now); return { from: localISO(s), to: localISO(now), label: `${fyLabel(now)} to date` } }
    case 'last_fy': { const s = fyStart(now); s.setFullYear(s.getFullYear() - 1); const e = new Date(s.getFullYear() + 1, 2, 31); return { from: localISO(s), to: localISO(e), label: fyLabel(s) } }
    case 'custom': return { from: custom?.from || localISO(fyStart(now)), to: custom?.to || localISO(now), label: 'Custom range' }
  }
}
// The same period one step earlier (for growth comparisons)
export function previousPeriod(from: string, to: string) {
  const f = new Date(from), t = new Date(to)
  const months = (t.getFullYear() - f.getFullYear()) * 12 + t.getMonth() - f.getMonth() + 1
  const pf = new Date(f.getFullYear(), f.getMonth() - months, 1)
  const pt = new Date(t.getFullYear(), t.getMonth() - months, Math.min(t.getDate(), new Date(t.getFullYear(), t.getMonth() - months + 1, 0).getDate()))
  return { from: localISO(pf), to: localISO(pt) }
}
