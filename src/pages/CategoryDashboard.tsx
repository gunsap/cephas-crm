// Product-category dashboards (Gloves, Medical Devices, Medical Plastics). Same
// shared analytics as every other dashboard, scoped to one category, plus the
// attribute analytics that matter for that category (length / thickness / lining /
// size for gloves, size and material for catheters, process and RFQ/NPD for plastics).
import { useMemo } from 'react'
import { Boxes, Factory, Flame, Globe2, Layers, Package, Ruler, Target, Wrench } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import * as A from '../lib/analytics'
import { inr, monthLabel, num, pct } from '../lib/format'
import { ErrorBox, Avatar, Card, Kpi, PageHeader, Progress, SkeletonRows, shortCat } from '../components/ui'
import { Donut, HBars, StackedBars, TrendChart, PALETTE } from '../components/charts'
import { Drill, FilterBar, SectionTitle, useF, useWeights } from '../components/dash'

const ITEMS = `from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id join crm.order_credits oc on oc.order_id = o.id
  join crm.products p on p.id = i.product_id join crm.product_families pf on pf.id = p.family_id join crm.customers c on c.id = o.customer_id
  where o.status <> 'Cancelled' and o.order_date between $1 and $2 and o.category_id = $3 and ($4::uuid is null or oc.user_id = $4)`
const V = `sum(i.amount * o.fx_rate * oc.share_pct / 100)::float`
const QTY = `sum(i.quantity * oc.share_pct / 100)::float`

const INTRO: Record<string, string> = {
  GLV: 'Cephas Safe Tech, Virudhunagar · industrial safety gloves sold by all six executives',
  MED: 'Cephas Medical, Chennai MEPZ SEZ · catheters, dipped products and other medical devices',
  PLS: 'Cephas Medical, Chennai MEPZ SEZ · moulded components, RFQs and new product development',
}

export default function CategoryDashboard({ code }: { code: 'GLV' | 'MED' | 'PLS' }) {
  const { categories, go, openDrawer } = useApp()
  const cat = categories.find((c) => c.code === code)
  const f = useF({ cats: cat ? [cat.id] : [] })
  const d = useQuery(async () => {
    if (!cat) return null
    const P = [f.from, f.to, cat.id, f.user]
    const attrs = await q(`select key, label, data_type from crm.attribute_definitions where category_id = $1 and is_analytic order by sort`, [cat.id])
    const attrData = await Promise.all(attrs.map((a: any) => {
      // Multi-value attributes (sizes) are read from the ordered line; single values from the product master
      const expr = a.data_type === 'multiselect' ? `coalesce(i.variant_attrs->>'${a.key === 'sizes' ? 'size' : a.key}', 'Unspecified')` : `coalesce(p.attributes->>'${a.key}', 'Unspecified')`
      return q(`select ${expr} as name, ${V} as v, ${QTY} as qty ${ITEMS} group by 1 order by 2 desc`, P)
    }))
    const [k, prevK, monthly, execs, byCust, byCountry, byType, stages, products, families, brand, qty, prevQty] = await Promise.all([
      A.kpis(f), A.kpis({ ...f, from: shiftY(f.from), to: shiftY(f.to) }), A.monthly(f, 12), A.execTable(f), A.revenueBy(f, 'customer', 10), A.revenueBy(f, 'country', 10), A.revenueBy(f, 'customer_type', 10), A.pipelineByStage(f),
      q(`select p.id, p.model_code, p.name, ${V} as v, ${QTY} as qty, count(distinct o.customer_id)::int as customers ${ITEMS} group by 1, 2, 3 order by v desc`, P),
      q(`select pf.name, ${V} as v ${ITEMS} group by 1 order by 2 desc`, P),
      q(`select case when pf.name ilike '%private label%' or pf.name ilike '%OEM%' or pf.name ilike '%contract%' or c.customer_type in ('OEM Customer','Private Label Customer','Contract Manufacturing Customer') then 'OEM / private label / contract' else 'Cephas brand' end as name, ${V} as v ${ITEMS} group by 1 order by 2 desc`, P),
      one1(`select coalesce(${QTY}, 0) as qty ${ITEMS}`, P),
      one1(`select coalesce(${QTY}, 0) as qty ${ITEMS}`, [shiftY(f.from), shiftY(f.to), cat.id, f.user]),
    ])
    let extra: any = {}
    if (code === 'PLS') {
      const [npd, rfq] = await Promise.all([
        q(`select o.id, o.code, o.title, s.name as stage, round(o.value * crm.fx(o.currency, current_date))::float as v, o.expected_close from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id
             left join crm.products p on p.id = o.product_id left join crm.product_families pf on pf.id = p.family_id
            where o.category_id = $1 and not s.is_won and not s.is_lost and (pf.name in ('New Product Development','Customised Components') or o.title ilike '%NPD%' or o.title ilike '%new%') and ($2::uuid is null or o.owner_id = $2) order by v desc limit 8`, [cat.id, f.user]),
        one1(`select count(*) filter (where created_at::date between $1 and $2)::int as received,
               count(*) filter (where s.is_won and closed_at::date between $1 and $2)::int as won, count(*) filter (where s.is_lost and closed_at::date between $1 and $2)::int as lost,
               count(*) filter (where not s.is_won and not s.is_lost)::int as open
             from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where o.category_id = $3 and ($4::uuid is null or o.owner_id = $4)`, [f.from, f.to, cat.id, f.user]),
      ])
      extra = { npd, rfq }
    }
    if (code === 'GLV') {
      extra.distributors = await q(`select c.customer_type as name, ${V} as v, count(distinct c.id)::int as n ${ITEMS} and c.customer_type in ('Distributor','Dealer','Importer') group by 1 order by 2 desc`, P)
    }
    return { attrs, attrData, k, prevK, monthly, execs, byCust, byCountry, byType, stages, products, families, brand, qty: qty.qty, prevQty: prevQty.qty, ...extra }
  }, [cat?.id, f.from, f.to, f.user])

  const x = d.data
  const w = useWeights()
  const ranked = useMemo(() => (x ? A.rank(x.execs, w) : []), [x, w])
  if (!cat) return <SkeletonRows n={6} h={60} />
  const unit = cat.unit_label === 'pair' ? 'pairs' : cat.unit_label === 'unit' ? 'units' : cat.unit_label
  const ach = x?.k.target ? (x.k.revenue / x.k.target) * 100 : 0
  const growth = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null)
  const drillOrders = (title: string, extra = 'true', params: unknown[] = []) => openDrawer(<Drill title={title} kind="orders" where={`v.order_date between $1 and $2 and v.category_id = $3 and ($4::uuid is null or v.user_id = $4) and ${extra}`} params={[f.from, f.to, cat.id, f.user, ...params]} />)
  const drillOpps = (title: string, extra = 'v.is_open') => openDrawer(<Drill title={title} kind="opps" where={`v.category_id = $1 and ($2::uuid is null or v.user_id = $2) and ${extra}`} params={[cat.id, f.user]} />)
  const icon = code === 'GLV' ? <Layers size={22} /> : code === 'MED' ? <Package size={22} /> : <Factory size={22} />

  return (
    <div>
      <PageHeader title={<span className="inline-flex items-center gap-3"><span className="h-11 w-11 rounded-xl grid place-items-center text-white" style={{ background: cat.color }}>{icon}</span>{cat.name}</span>} subtitle={INTRO[code]} />
      <FilterBar showCategory={false} />
      {d.error ? <ErrorBox error={d.error} onRetry={d.reload} /> : !x ? <SkeletonRows n={8} h={70} /> : <>
        <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          <Kpi label="Revenue" value={inr(x.k.revenue)} delta={growth(x.k.revenue, x.prevK.revenue)} deltaLabel="YoY" onClick={() => drillOrders(`${shortCat(cat.name)} orders`)} />
          <Kpi label="Target" value={inr(x.k.target)} sub={`${pct(ach, 0)} achieved`} progress={ach} icon={<Target size={16} />} />
          <Kpi label={`Quantity (${unit})`} value={num(x.qty)} delta={growth(x.qty, x.prevQty)} deltaLabel="YoY" icon={<Boxes size={16} />} />
          <Kpi label="Orders" value={num(x.k.orders)} sub={`avg ${inr(x.k.orders ? x.k.revenue / x.k.orders : 0)}`} />
          <Kpi label="Pipeline" value={inr(x.k.pipeline)} sub={`${x.k.open_opps} open`} onClick={() => drillOpps('Open pipeline')} icon={<Flame size={16} />} />
          <Kpi label="Weighted" value={inr(x.k.weighted_pipeline)} onClick={() => drillOpps('Weighted pipeline')} />
          <Kpi label="Export share" value={pct(x.k.revenue ? (x.k.export_revenue / x.k.revenue) * 100 : 0, 0)} sub={inr(x.k.export_revenue)} icon={<Globe2 size={16} />} onClick={() => drillOrders('Export orders', 'v.is_export')} />
          <Kpi label="New customers" value={num(x.k.new_customers)} sub={`${x.k.won} won · ${x.k.lost} lost`} />
        </div>

        <div className="grid xl:grid-cols-[2fr_1fr] gap-4 mt-4">
          <Card title="Monthly revenue vs target" subtitle="Dashed line: same month last year">
            <TrendChart data={x.monthly.map((m: any) => ({ ...m, m: monthLabel(m.month) }))} x="m" height={280} series={[{ key: 'revenue', label: 'Revenue', color: cat.color }, { key: 'target', label: 'Target', type: 'line', color: '#d9682f' }, { key: 'last_year', label: 'Last year', type: 'line', color: '#94a3b8', dashed: true }]} />
          </Card>
          <Card title="Executive contribution" subtitle="Every executive sells this category">
            <div className="space-y-3">{ranked.map((r) => (
              <button key={r.id} className="w-full text-left" onClick={() => go({ page: 'team', id: r.id })}>
                <div className="flex items-center justify-between gap-2 text-[13px]"><span className="inline-flex items-center gap-2 font-semibold ink"><Avatar name={r.full_name} color={r.avatar_color} size={22} />{r.full_name}</span><b className="ink">{inr(r.revenue)}</b></div>
                <Progress value={r.achievement} className="mt-1.5" /><div className="text-[11.5px] muted mt-0.5">{pct(r.achievement, 0)} of {inr(r.target)} · weighted pipeline {inr(r.weighted)}</div>
              </button>))}</div>
          </Card>
        </div>

        {/* ----------------------------------- attribute analytics */}
        <SectionTitle sub={`Credited revenue and ${unit} by product attribute in the period. Attributes are configured per category in Administration.`}>{code === 'GLV' ? 'Glove specification demand' : code === 'MED' ? 'Device specification demand' : 'Process and material mix'}</SectionTitle>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
          {x.attrs.map((a: any, i: number) => (
            <Card key={a.key} title={<span className="inline-flex items-center gap-2"><Ruler size={14} className="muted" />By {a.label.toLowerCase()}</span>}>
              {!x.attrData[i].length ? <div className="muted text-[13px]">No orders in period.</div> :
                <HBars data={x.attrData[i]} label="name" value="v" color={PALETTE[i % PALETTE.length]} secondary={(r) => `${num(r.qty)} ${unit}`} />}
            </Card>))}
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
          <Card title="Top products" subtitle={`Revenue · ${unit} · customers`}>
            <HBars data={x.products.slice(0, 8)} label="model_code" value="v" color={cat.color} secondary={(r) => `${num(r.qty)} ${unit} · ${r.customers} cust.`} onClick={() => go('products')} />
          </Card>
          <Card title="By product family"><Donut data={x.families} label="name" value="v" height={210} /></Card>
          <Card title={code === 'PLS' ? 'Own components vs contract' : 'Cephas brand vs OEM / private label'}>
            <Donut data={x.brand.map((b: any, i: number) => ({ ...b, color: i ? '#94a3b8' : cat.color }))} label="name" value="v" height={210} />
          </Card>
        </div>

        {code === 'PLS' && x.rfq && <>
          <SectionTitle sub="RFQ pipeline runs on its own configurable stages (drawing review, tooling quote, T1 sample, PPAP).">RFQ and new product development</SectionTitle>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Kpi label="RFQs received" value={num(x.rfq.received)} sub="in period" icon={<Wrench size={16} />} />
            <Kpi label="RFQs open" value={num(x.rfq.open)} onClick={() => drillOpps('Open RFQs')} />
            <Kpi label="Won" value={num(x.rfq.won)} sub="in period" />
            <Kpi label="RFQ win rate" value={pct(x.rfq.won + x.rfq.lost ? (x.rfq.won / (x.rfq.won + x.rfq.lost)) * 100 : 0, 0)} />
          </div>
          <Card title="New product development projects" subtitle="Open opportunities in NPD and customised components">
            {!x.npd.length ? <div className="muted text-[13px]">No open NPD projects.</div> : (
              <table className="table"><thead><tr><th>Project</th><th>Stage</th><th className="num">Value</th></tr></thead><tbody>
                {x.npd.map((o: any) => <tr key={o.id} className="cursor-pointer" onClick={async () => { const m = await import('../components/forms'); openDrawer(<m.OpportunityDrawer id={o.id} />) }}><td><b className="ink">{o.title}</b><div className="text-[12px] muted">{o.code}</div></td><td>{o.stage}</td><td className="num">{inr(o.v)}</td></tr>)}
              </tbody></table>)}
          </Card>
        </>}

        <SectionTitle sub="Where the category sells and to whom">Markets and customers</SectionTitle>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card title="Top customers"><HBars data={x.byCust} label="name" value="v" color={cat.color} onClick={(r) => go({ page: 'account', id: r.k })} /></Card>
          <Card title="By country"><HBars data={x.byCountry} label="name" value="v" color="#0ea5e9" onClick={(r) => drillOrders(`Country: ${r.name}`, 'v.country = $5', [r.k])} /></Card>
          <Card title="By customer type / industry"><HBars data={x.byType} label="name" value="v" color="#7c3aed" onClick={(r) => drillOrders(`Segment: ${r.name}`, 'v.customer_type = $5', [r.k])} /></Card>
          <Card title="Pipeline by stage">
            <StackedBars horizontal height={Math.max(220, x.stages.length * 26)} data={x.stages.map((s: any) => ({ s: s.stage, Value: s.v, Weighted: s.w }))} x="s" series={[{ key: 'Value', label: 'Value', color: '#cbd5e1' }, { key: 'Weighted', label: 'Weighted', color: cat.color }]} onClick={(r) => drillOpps(`Stage: ${r.s}`, `v.is_open and v.stage = '${r.s.replace(/'/g, "''")}'`)} />
          </Card>
        </div>
        {code === 'GLV' && x.distributors?.length > 0 && (
          <Card className="mt-4" title="Channel partners" subtitle="Distributors, dealers and importers">
            <div className="grid sm:grid-cols-3 gap-4">{x.distributors.map((r: any) => <div key={r.name}><div className="text-[12px] muted font-semibold">{r.name}s · {r.n} accounts</div><div className="text-[22px] font-extrabold ink">{inr(r.v)}</div></div>)}</div>
          </Card>)}
      </>}
    </div>
  )
}
const shiftY = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace('-02-29', '-02-28')
async function one1(sql: string, p: unknown[]) { return (await q(sql, p))[0] || {} }
