import { useState } from 'react'
import { Plus } from 'lucide-react'
import { q } from '../db/client'
import { useAction, useApp, useQuery } from '../lib/app'
import { inr, pct } from '../lib/format'
import { Card, DataTable, Drawer, Field, PageHeader, type Column } from '../components/ui'
import { HBars } from '../components/charts'

export default function Competitors() {
  const { openDrawer, can, scopeCategories } = useApp()
  const d = useQuery(async () => ({
    rows: await q(`select c.*, count(oc.id)::int as deals,
        count(oc.id) filter (where s.is_won)::int as won, count(oc.id) filter (where s.is_lost)::int as lost,
        count(oc.id) filter (where oc.is_existing_supplier)::int as incumbent,
        coalesce(sum(o.value * crm.fx(o.currency, current_date)) filter (where s.is_lost), 0) as lost_value
      from crm.competitors c left join crm.opportunity_competitors oc on oc.competitor_id = c.id left join crm.opportunities o on o.id = oc.opportunity_id and ($1::uuid[] is null or o.category_id = any($1)) left join crm.opportunity_stages s on s.id = o.stage_id
      group by c.id order by deals desc`, [scopeCategories]),
    reasons: await q(`select loss_reason as r, count(*)::int n, sum(value * crm.fx(currency, current_date)) v from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where s.is_lost and ($1::uuid[] is null or o.category_id = any($1)) group by 1 order by 3 desc`, [scopeCategories]),
    adv: await q(`select our_advantage as a, count(*)::int n from crm.opportunity_competitors oc join crm.opportunities o on o.id = oc.opportunity_id join crm.opportunity_stages s on s.id = o.stage_id where s.is_won and our_advantage is not null group by 1 order by 2 desc`),
  }), [scopeCategories])
  const cols: Column<any>[] = [
    { key: 'name', label: 'Competitor', render: (r) => <div><div className="font-bold ink">{r.name}</div><div className="text-[12px] muted">{r.country}</div></div> },
    { key: 'strengths', label: 'Strengths', hideBelow: 'md' }, { key: 'weaknesses', label: 'Weaknesses', hideBelow: 'md' },
    { key: 'deals', label: 'Deals met', num: true }, { key: 'incumbent', label: 'Incumbent at', num: true, hideBelow: 'lg' },
    { key: 'winrate', label: 'Our win rate', num: true, value: (r) => (r.won + r.lost ? (r.won / (r.won + r.lost)) * 100 : null), render: (r) => (r.won + r.lost ? pct((r.won / (r.won + r.lost)) * 100, 0) : '—') },
    { key: 'lost_value', label: 'Value lost to them', money: true, render: (r) => inr(r.lost_value) },
  ]
  return <>
    <PageHeader title="Competitor & market intelligence" subtitle="Captured on each opportunity: who we met, their price, why customers prefer them and how we won or lost."
      actions={can('opportunities.manage') && <button className="btn btn-primary" onClick={() => openDrawer(<CompetitorForm />)}><Plus size={16} />Add competitor</button>} />
    <div className="grid lg:grid-cols-2 gap-4 mb-5">
      <Card title="Why we lose" subtitle="Lost opportunity value by reason">{d.data && <HBars data={d.data.reasons} label="r" value="v" color="#dc2626" secondary={(r) => `${r.n} deals`} />}</Card>
      <Card title="Why we win against competitors" subtitle="Our advantage recorded on won deals">{d.data && <HBars data={d.data.adv} label="a" value="n" money={false} color="#059669" />}</Card>
    </div>
    <DataTable columns={cols} rows={d.data?.rows} loading={d.loading} error={d.error} exportName="Competitors" onRow={(r) => can('admin.masters') && openDrawer(<CompetitorForm c={r} />)} />
  </>
}
function CompetitorForm({ c }: { c?: any }) {
  const { openDrawer } = useApp()
  const { run, busy } = useAction()
  const [f, setF] = useState<any>(c || { name: '', country: '', website: '', strengths: '', weaknesses: '' })
  const save = () => run(() => c ? q(`update crm.competitors set name=$2, country=$3, website=$4, strengths=$5, weaknesses=$6 where id=$1`, [c.id, f.name, f.country, f.website, f.strengths, f.weaknesses])
    : q(`insert into crm.competitors(name, country, website, strengths, weaknesses) values ($1,$2,$3,$4,$5)`, [f.name, f.country, f.website, f.strengths, f.weaknesses]), 'Competitor saved').then((r) => r !== undefined && openDrawer(null))
  return <Drawer title={c ? c.name : 'New competitor'} onClose={() => openDrawer(null)} width={560} footer={<><button className="btn btn-outline" onClick={() => openDrawer(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !f.name.trim()} onClick={save}>Save</button></>}>
    <div className="grid gap-4">{[['name', 'Name'], ['country', 'Country'], ['website', 'Website'], ['strengths', 'Strengths'], ['weaknesses', 'Weaknesses']].map(([k, l]) => <Field key={k} label={l} required={k === 'name'}><input className="input" value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>)}</div>
  </Drawer>
}
