export const SYM: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', AUD: 'A$', SGD: 'S$', JPY: '¥' }

// Indian-system compact money: ₹4.25 Cr, ₹38.6 L, ₹92,400
export function inr(v: number | null | undefined, opts: { compact?: boolean; dp?: number } = {}) {
  const n = Number(v || 0)
  const { compact = true } = opts
  const a = Math.abs(n)
  if (compact && a >= 1e7) return `₹${(n / 1e7).toFixed(opts.dp ?? 2)} Cr`
  if (compact && a >= 1e5) return `₹${(n / 1e5).toFixed(opts.dp ?? 1)} L`
  return '₹' + Math.round(n).toLocaleString('en-IN')
}
export function money(v: number | null | undefined, cur = 'INR', compact = false) {
  if (cur === 'INR') return inr(v, { compact })
  const n = Number(v || 0)
  if (compact && Math.abs(n) >= 1e6) return `${SYM[cur] ?? cur + ' '}${(n / 1e6).toFixed(2)}M`
  if (compact && Math.abs(n) >= 1e3) return `${SYM[cur] ?? cur + ' '}${(n / 1e3).toFixed(1)}K`
  return (SYM[cur] ?? cur + ' ') + n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: n % 1 ? 2 : 0 })
}
export const num = (v: number | null | undefined, dp = 0) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: dp, minimumFractionDigits: dp })
export const pct = (v: number | null | undefined, dp = 1) => (v == null || !isFinite(v) ? '—' : `${Number(v).toFixed(dp)}%`)
export const ratio = (a: number, b: number) => (b ? (a / b) * 100 : 0)

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function date(v: string | null | undefined) {
  if (!v) return '—'
  const [y, m, d] = v.slice(0, 10).split('-').map(Number)
  return `${String(d).padStart(2, '0')} ${MON[m - 1]} ${y}`
}
export function dateTime(v: string | null | undefined) {
  if (!v) return '—'
  const d = new Date(v)
  return `${date(localISO(d))}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
}
export function time(v: string | null | undefined) {
  if (!v) return ''
  return new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
}
export function monthLabel(v: string) { const [y, m] = v.split('-').map(Number); return `${MON[m - 1]} ${String(y).slice(2)}` }
export function localISO(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export function daysBetween(a: string, b = localISO()) { return Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000) }
export function ago(v: string | null | undefined) {
  if (!v) return 'never'
  const s = (Date.now() - new Date(v).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  const d = Math.floor(s / 86400)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase()
export const esc = (s: unknown) => String(s ?? '')
