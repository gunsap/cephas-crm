// Chart wrappers: one consistent look across every dashboard.
import type { ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { inr, num } from '../lib/format'

export const PALETTE = ['#0e7085', '#7c3aed', '#c2410c', '#0891b2', '#16a34a', '#db2777', '#ca8a04', '#475569', '#2563eb', '#dc2626']
const axisMoney = (v: number) => (Math.abs(v) >= 1e7 ? `${(v / 1e7).toFixed(v >= 1e8 ? 0 : 1)}Cr` : Math.abs(v) >= 1e5 ? `${Math.round(v / 1e5)}L` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}K` : String(v))
const tipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, boxShadow: '0 8px 24px -10px rgba(0,0,0,.25)', fontSize: 12.5, color: 'var(--ink)' }

type Series = { key: string; label: string; color?: string; type?: 'bar' | 'line' | 'area'; stack?: string; money?: boolean; dashed?: boolean }

export function TrendChart({ data, x, series, height = 260, money = true, onClick }: { data: any[]; x: string; series: Series[]; height?: number; money?: boolean; onClick?: (row: any) => void }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} onClick={(e: any) => onClick && e?.activePayload?.[0] && onClick(e.activePayload[0].payload)}>
          <defs>{series.map((s, i) => (
            <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color || PALETTE[i]} stopOpacity={0.28} /><stop offset="100%" stopColor={s.color || PALETTE[i]} stopOpacity={0} />
            </linearGradient>))}</defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey={x} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={12} />
          <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={money ? axisMoney : (v) => num(v)} />
          <Tooltip contentStyle={tipStyle} cursor={{ fill: 'color-mix(in oklab, var(--color-brand-500) 8%, transparent)' }} formatter={(v: any, n: any) => [money ? inr(v) : num(v), n]} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />}
          {series.map((s, i) => {
            const c = s.color || PALETTE[i]
            if (s.type === 'line') return <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={c} strokeWidth={2.2} strokeDasharray={s.dashed ? '5 4' : undefined} dot={false} activeDot={{ r: 4 }} />
            if (s.type === 'area') return <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={c} strokeWidth={2.2} fill={`url(#g-${s.key})`} stackId={s.stack} />
            return <Bar key={s.key} dataKey={s.key} name={s.label} fill={c} radius={s.stack ? 0 : [5, 5, 0, 0]} maxBarSize={34} stackId={s.stack} cursor={onClick ? 'pointer' : undefined} />
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function HBars({ data, label, value, color, money = true, height, onClick, max: maxIn, secondary }: {
  data: any[]; label: string; value: string; color?: string | ((r: any, i: number) => string); money?: boolean; height?: number; onClick?: (r: any) => void; max?: number; secondary?: (r: any) => ReactNode
}) {
  const max = maxIn ?? Math.max(1, ...data.map((d) => Number(d[value]) || 0))
  return (
    <div className="space-y-2.5" style={{ maxHeight: height, overflowY: height ? 'auto' : undefined }}>
      {data.map((d, i) => {
        const c = typeof color === 'function' ? color(d, i) : color || PALETTE[0]
        return (
          <button key={i} type="button" className="block w-full text-left group" onClick={() => onClick?.(d)} disabled={!onClick}>
            <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="font-semibold ink truncate group-hover:underline decoration-dotted underline-offset-2">{d[label]}</span>
              <span className="font-bold ink whitespace-nowrap tabular-nums">{money ? inr(d[value]) : num(d[value])}{secondary && <span className="muted font-medium ml-2">{secondary(d)}</span>}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-[color:var(--border)]/60 overflow-hidden">
              <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(Number(d[value]) / max) * 100}%`, background: c }} />
            </div>
          </button>
        )
      })}
    </div>
  )
}

export function Donut({ data, label, value, colors, height = 220, money = true, center, onClick }: { data: any[]; label: string; value: string; colors?: string[]; height?: number; money?: boolean; center?: ReactNode; onClick?: (r: any) => void }) {
  const total = data.reduce((s, d) => s + Number(d[value] || 0), 0)
  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div className="relative shrink-0" style={{ width: height, height }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey={value} nameKey={label} innerRadius="66%" outerRadius="96%" paddingAngle={1.5} stroke="none" onClick={(d: any) => onClick?.(d.payload ?? d)} cursor={onClick ? 'pointer' : undefined}>
              {data.map((d, i) => <Cell key={i} fill={d.color || colors?.[i] || PALETTE[i % PALETTE.length]} />)}
            </Pie>
            <Tooltip contentStyle={tipStyle} formatter={(v: any, n: any) => [money ? inr(v) : num(v), n]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 grid place-items-center pointer-events-none text-center">{center ?? <div><div className="text-[11px] muted font-semibold">Total</div><div className="text-[16px] font-extrabold ink">{money ? inr(total) : num(total)}</div></div>}</div>
      </div>
      <ul className="w-full space-y-1.5 text-[12.5px]">
        {data.map((d, i) => (
          <li key={i}><button className="w-full flex items-center gap-2 text-left hover:underline decoration-dotted" onClick={() => onClick?.(d)} disabled={!onClick}>
            <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: d.color || colors?.[i] || PALETTE[i % PALETTE.length] }} />
            <span className="flex-1 truncate ink font-medium">{d[label]}</span>
            <span className="font-bold ink tabular-nums">{money ? inr(d[value]) : num(d[value])}</span>
            <span className="w-11 text-right muted tabular-nums">{total ? ((Number(d[value]) / total) * 100).toFixed(0) : 0}%</span>
          </button></li>
        ))}
      </ul>
    </div>
  )
}

export function Funnel({ steps, onClick }: { steps: { label: string; value: number; sub?: string; color?: string }[]; onClick?: (s: any) => void }) {
  const max = Math.max(1, ...steps.map((s) => s.value))
  return (
    <div className="space-y-1.5">
      {steps.map((s, i) => {
        const conv = i > 0 && steps[i - 1].value ? (s.value / steps[i - 1].value) * 100 : null
        return (
          <button key={s.label} className="w-full flex items-center gap-3 group text-left" onClick={() => onClick?.(s)} disabled={!onClick}>
            <span className="w-28 shrink-0 text-[12.5px] font-semibold muted truncate group-hover:text-[color:var(--ink)]">{s.label}</span>
            <div className="flex-1 h-8 relative">
              <div className="h-full rounded-md mx-auto flex items-center justify-center text-white text-[12.5px] font-bold transition-all duration-700"
                style={{ width: `${Math.max(8, (s.value / max) * 100)}%`, background: s.color || PALETTE[0], opacity: 1 - i * 0.07 }}>{num(s.value)}</div>
            </div>
            <span className="w-14 text-right text-[12px] muted tabular-nums">{conv != null ? `${conv.toFixed(0)}%` : ''}</span>
          </button>
        )
      })}
    </div>
  )
}

export function StackedBars({ data, x, series, height = 260, money = true, horizontal = false, onClick }: { data: any[]; x: string; series: Series[]; height?: number; money?: boolean; horizontal?: boolean; onClick?: (r: any) => void }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 6, right: 10, left: horizontal ? 10 : 0, bottom: 0 }} onClick={(e: any) => onClick && e?.activePayload?.[0] && onClick(e.activePayload[0].payload)}>
          <CartesianGrid horizontal={!horizontal} vertical={horizontal} strokeDasharray="3 3" />
          {horizontal ? <><XAxis type="number" tickLine={false} axisLine={false} tickFormatter={money ? axisMoney : (v) => num(v)} /><YAxis type="category" dataKey={x} tickLine={false} axisLine={false} width={120} /></>
            : <><XAxis dataKey={x} tickLine={false} axisLine={false} interval={0} /><YAxis tickLine={false} axisLine={false} width={48} tickFormatter={money ? axisMoney : (v) => num(v)} /></>}
          <Tooltip contentStyle={tipStyle} cursor={{ fill: 'color-mix(in oklab, var(--color-brand-500) 8%, transparent)' }} formatter={(v: any, n: any) => [money ? inr(v) : num(v), n]} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} stackId={s.stack} fill={s.color || PALETTE[i]} maxBarSize={30} radius={s.stack ? 0 : horizontal ? [0, 5, 5, 0] : [5, 5, 0, 0]} cursor={onClick ? 'pointer' : undefined} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function Spark({ data, k, color = '#0e7085', height = 34 }: { data: any[]; k: string; color?: string; height?: number }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs><linearGradient id={`sp-${k}-${color}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.35} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
          <Area type="monotone" dataKey={k} stroke={color} strokeWidth={1.8} fill={`url(#sp-${k}-${color})`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
