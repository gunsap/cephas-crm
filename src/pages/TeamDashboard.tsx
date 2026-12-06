// Sales manager comparison dashboard: all six executives side by side, ranked by a
// configurable weighted score (not lead volume), with period-over-period comparison,
// category matrix and trends. Opening an executive shows their own dashboard.
import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { ArrowDownRight, ArrowUpRight, ChevronRight, Info, Trophy } from 'lucide-react'
import { useApp, useQuery } from '../lib/app'
import * as A from '../lib/analytics'
import { previousPeriod } from '../lib/period'
import { inr, monthLabel, num, pct } from '../lib/format'
import { ErrorBox, Avatar, Card, Kpi, PageHeader, Progress, Segmented, SkeletonRows } from '../components/ui'
import { HBars, StackedBars, TrendChart } from '../components/charts'
import { FilterBar, SectionTitle, WEIGHT_LABELS, useF, useWeights, weightText } from '../components/dash'
import { Matrix } from './MDDashboard'
import ExecDashboard from './ExecDashboard'

type Metric = 'revenue' | 'achievement' | 'weighted' | 'conversion' | 'compliance' | 'new_customers' | 'avg_deal'
const METRICS: { key: Metric; label: string; money?: boolean; pct?: boolean }[] = [
  { key: 'achievement', label: 'Achievement', pct: true }, { key: 'revenue', label: 'Revenue', money: true }, { key: 'weighted', label: 'Weighted pipeline', money: true },
  { key: 'conversion', label: 'Win rate', pct: true }, { key: 'compliance', label: 'Follow-up compliance', pct: true }, { key: 'new_customers', label: 'New customers' }, { key: 'avg_deal', label: 'Avg deal', money: true },
]

export default function TeamDashboard() {
  const { route, user, can } = useApp()
  if (route.id) return <ExecDashboard key={route.id} userId={route.id} />
  if (!can('records.view_all') && !can('records.view_team')) return <ExecDashboard userId={user.id} />
  return <Team />
}

function Team() {
  const { categories, go, setFilters } = useApp()
  const f = useF({ user: null })
  const prev = previousPeriod(f.from, f.to)
  const w = useWeights()
  const [metric, setMetric] = useState<Metric>('achievement')
  const d = useQuery(async () => {
    const [rows, prevRows, matrix, trend, k] = await Promise.all([A.execTable(f), A.execTable({ ...f, ...prev }), A.execCategoryMatrix(f), A.execMonthly(f, 12), A.kpis(f)])
    return { rows, prevRows, matrix, trend, k }
  }, [f.from, f.to, JSON.stringify(f.cats)])
  const x = d.data
  const ranked = useMemo(() => (x ? A.rank(x.rows, w) : []), [x, w])
  const prevRanked = useMemo(() => (x ? A.rank(x.prevRows, w) : []), [x, w])
  const trend = useMemo(() => {
    if (!x) return []
    const months = [...new Set(x.trend.map((r: any) => r.month))].sort() as string[]
    return months.map((m) => ({ m: monthLabel(m), ...Object.fromEntries(ranked.map((r) => [r.full_name.split(' ')[0], x.trend.find((t: any) => t.month === m && t.user_id === r.id)?.v || 0])) }))
  }, [x, ranked])
  const M = METRICS.find((m) => m.key === metric)!
  const fmt = (v: number) => (M.money ? inr(v) : M.pct ? pct(v, 0) : num(v))
  const tot = (k: string, rows = ranked) => rows.reduce((s, r) => s + Number(r[k] || 0), 0)
  const colors = ['#2c4a6b', '#7c3aed', '#d9682f', '#0ea5e9', '#16a34a', '#db2777']

  return (
    <div>
      <PageHeader title="Team performance" subtitle="All six sales executives compared individually and collectively, across every product category" />
      <FilterBar showExec={false} />
      {d.error ? <ErrorBox error={d.error} onRetry={d.reload} /> : !x ? <SkeletonRows n={8} h={60} /> : <>
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <Kpi label="Team revenue" value={inr(tot('revenue'))} delta={tot('revenue', prevRanked) ? ((tot('revenue') - tot('revenue', prevRanked)) / tot('revenue', prevRanked)) * 100 : null} deltaLabel="vs previous period" />
          <Kpi label="Team target" value={inr(tot('target'))} progress={tot('target') ? (tot('revenue') / tot('target')) * 100 : 0} sub={`${pct(tot('target') ? (tot('revenue') / tot('target')) * 100 : 0, 0)} achieved`} />
          <Kpi label="Weighted pipeline" value={inr(tot('weighted'))} sub={`${inr(tot('pipeline'))} total`} />
          <Kpi label="Won / lost" value={`${tot('won')} / ${tot('lost')}`} sub={`win rate ${pct(tot('won') + tot('lost') ? (tot('won') / (tot('won') + tot('lost'))) * 100 : 0, 0)}`} />
          <Kpi label="New customers" value={num(tot('new_customers'))} />
          <Kpi label="Overdue follow-ups" value={num(tot('overdue'))} tone={tot('overdue') > 20 ? 'warn' : undefined} onClick={() => go('activities')} />
        </div>
        <p className="mt-2 text-[12px] muted flex items-center gap-1.5"><Info size={13} />Team totals equal the group total: shared deals are credited by percentage, never counted twice.</p>

        <SectionTitle sub={`Score = ${weightText(w)} (weights set in Administration → Settings). Lead volume is not a factor.`}>Ranking</SectionTitle>
        <div className="grid xl:grid-cols-3 gap-4">
          {ranked.slice(0, 3).map((r, i) => (
            <button key={r.id} onClick={() => go({ page: 'team', id: r.id })} className={clsx('card rise p-5 text-left hover:border-[color:var(--color-brand-400)] transition-colors', i === 0 && 'ring-2 ring-amber-300/60')}>
              <div className="flex items-center gap-3"><Avatar name={r.full_name} color={r.avatar_color} size={44} /><div className="min-w-0"><div className="font-extrabold ink text-[16px]">{r.full_name}</div><div className="text-[12px] muted">#{r.rank} · score {r.score.toFixed(0)}</div></div>{i === 0 && <Trophy className="ml-auto text-amber-500" size={22} />}</div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-[12px]">{Object.keys(w).filter((k) => w[k] > 0).slice(0, 6).map((k) => (
                <div key={k}><div className="muted truncate">{WEIGHT_LABELS[k]?.replace('pro-rata target ', '')}</div><Progress value={(r.parts[k] || 0) * 100} className="mt-1" height={4} /></div>))}</div>
            </button>))}
        </div>

        <div className="card rise overflow-hidden mt-4">
          <div className="overflow-x-auto scroll-thin">
            <table className="table min-w-[1120px]">
              <thead><tr><th>#</th><th>Executive</th><th className="num">Target</th><th className="num">Revenue</th><th>Achievement</th><th className="num">Pace</th><th className="num">vs prev.</th><th className="num">Weighted</th><th className="num">Won</th><th className="num">Win rate</th><th className="num">Leads → Qual.</th><th className="num">Compliance</th><th className="num">Score</th><th className="num">Move</th><th /></tr></thead>
              <tbody>{ranked.map((r) => {
                const p = prevRanked.find((z) => z.id === r.id); const g = p?.revenue ? ((r.revenue - p.revenue) / p.revenue) * 100 : null; const mv = p ? p.rank - r.rank : 0
                return (
                  <tr key={r.id} className="cursor-pointer" onClick={() => go({ page: 'team', id: r.id })}>
                    <td className="font-bold muted">{r.rank}</td>
                    <td><span className="inline-flex items-center gap-2.5"><Avatar name={r.full_name} color={r.avatar_color} size={28} /><b className="ink">{r.full_name}</b></span></td>
                    <td className="num">{inr(r.target)}</td><td className="num font-bold ink">{inr(r.revenue)}</td>
                    <td style={{ width: 140 }}><div className="flex items-center gap-2"><Progress value={r.achievement} className="flex-1" /><span className="text-[12px] font-bold w-10 text-right">{pct(r.achievement, 0)}</span></div></td>
                    <td className={clsx('num font-semibold', r.pace < 70 ? 'text-red-600' : r.pace >= 100 ? 'text-emerald-600' : '')}>{pct(r.pace, 0)}</td>
                    <td className="num">{g == null ? '—' : <span className={clsx('inline-flex items-center font-bold', g >= 0 ? 'text-emerald-600' : 'text-red-600')}>{g >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(g).toFixed(0)}%</span>}</td>
                    <td className="num">{inr(r.weighted)}</td><td className="num">{r.won}</td><td className="num">{pct(r.conversion, 0)}</td>
                    <td className="num">{r.leads} → {r.qualified}</td>
                    <td className={clsx('num', r.compliance < 80 && 'text-amber-600 font-bold')}>{pct(r.compliance, 0)}</td>
                    <td className="num font-extrabold ink">{r.score.toFixed(0)}</td>
                    <td className="num">{mv > 0 ? <span className="text-emerald-600 font-bold">▲{mv}</span> : mv < 0 ? <span className="text-red-600 font-bold">▼{-mv}</span> : <span className="muted">–</span>}</td>
                    <td><ChevronRight size={16} className="muted" /></td>
                  </tr>)
              })}</tbody>
            </table>
          </div>
        </div>

        <SectionTitle sub="Pick a measure to compare the six executives">Side-by-side comparison</SectionTitle>
        <Card title={M.label} actions={<Segmented size="sm" options={METRICS.map((m) => ({ key: m.key, label: m.label }))} value={metric} onChange={setMetric} />}>
          <HBars data={[...ranked].sort((a, b) => b[metric] - a[metric])} label="full_name" value={metric} money={!!M.money} color={(r) => r.avatar_color || '#2c4a6b'} secondary={(r) => fmt(r[metric])} onClick={(r) => go({ page: 'team', id: r.id })} max={M.pct ? Math.max(100, ...ranked.map((r) => r[metric])) : undefined} />
        </Card>

        <div className="grid xl:grid-cols-2 gap-4 mt-4">
          <Card title="Monthly revenue by executive" subtitle="Trailing twelve months, credited revenue">
            <TrendChart data={trend} x="m" height={300} series={ranked.map((r, i) => ({ key: r.full_name.split(' ')[0], label: r.full_name.split(' ')[0], type: 'line' as const, color: colors[i % colors.length] }))} />
          </Card>
          <Card title="Current vs previous period" subtitle={`Previous: ${prev.from} to ${prev.to}`}>
            <StackedBars data={ranked.map((r) => ({ n: r.full_name.split(' ')[0], Previous: prevRanked.find((p) => p.id === r.id)?.revenue || 0, Current: r.revenue }))} x="n" height={300} series={[{ key: 'Previous', label: 'Previous period', color: '#cbd5e1' }, { key: 'Current', label: 'Current period', color: '#2c4a6b' }]} />
          </Card>
        </div>

        <SectionTitle sub="Achieved against target for each executive in each category, with collective totals">Executive × category</SectionTitle>
        <Card><Matrix rows={x.matrix} categories={categories.filter((c) => !f.cats || f.cats.includes(c.id))} onClick={(u, c) => { setFilters({ categoryId: c }); go({ page: 'team', id: u }) }} /></Card>
      </>}
    </div>
  )
}
