// Shared analytics. Every dashboard (MD, manager, executive, category) calls
// these same functions with the same filter object, so figures always agree
// (business rule 9). Revenue and pipeline are read from the credit-based views,
// so an executive filter returns credited amounts and the totals across
// executives equal the group total (no double counting, rule 8).
import { q, one } from '../db/client'

export type F = { from: string; to: string; cats: string[] | null; user: string | null }

const W = (f: F, p: unknown[], cat = 'category_id', usr = 'user_id') => {
  const parts: string[] = []
  if (f.cats) { p.push(f.cats); parts.push(`${cat} = any($${p.length}::uuid[])`) }
  if (f.user) { p.push(f.user); parts.push(`${usr} = $${p.length}::uuid`) }
  return parts.length ? parts.join(' and ') : 'true'
}

export async function kpis(f: F) {
  return (await one<{ k: any }>(`select crm.kpis($1::date, $2::date, $3::uuid[], $4::uuid) as k`, [f.from, f.to, f.cats, f.user]))!.k
}

export async function targetFor(f: F, toDateOnly = false) {
  const p: unknown[] = [f.from, f.to]
  const t = await one(`select coalesce(sum(amount_inr), 0)::float as full,
      coalesce(sum(case when month_start + interval '1 month' <= current_date then amount_inr
                        when month_start <= current_date then amount_inr * extract(day from current_date) / extract(day from (month_start + interval '1 month - 1 day'))
                        else 0 end), 0)::float as to_date
    from crm.sales_targets where month_start between date_trunc('month', $1::date)::date and $2::date and ${W(f, p)}`, p)
  return toDateOnly ? t.to_date : t.full
}

// Monthly revenue vs target for the trailing window ending at f.to
export async function monthly(f: F, months = 12) {
  const p: unknown[] = [f.to, months - 1]
  const w = W(f, p)
  return q(`with m as (select generate_series(date_trunc('month', $1::date) - make_interval(months => $2), date_trunc('month', $1::date), interval '1 month')::date as m)
    select to_char(m.m, 'YYYY-MM') as month,
      coalesce((select sum(revenue_inr) from crm.v_revenue where date_trunc('month', order_date) = m.m and ${w}), 0)::float as revenue,
      coalesce((select sum(revenue_inr) from crm.v_revenue where date_trunc('month', order_date) = m.m and is_export and ${w}), 0)::float as export,
      coalesce((select sum(amount_inr) from crm.sales_targets where month_start = m.m and ${w}), 0)::float as target,
      coalesce((select sum(revenue_inr) from crm.v_revenue where date_trunc('month', order_date) = m.m - interval '1 year' and ${w}), 0)::float as last_year
    from m order by m.m`, p)
}

export async function monthlyByCategory(f: F, months = 12) {
  const p: unknown[] = [f.to, months - 1]
  return q(`select to_char(date_trunc('month', order_date), 'YYYY-MM') as month, category_id, sum(revenue_inr)::float as v from crm.v_revenue
    where order_date >= date_trunc('month', $1::date) - make_interval(months => $2) and order_date <= $1::date and ${W(f, p)} group by 1, 2 order by 1`, p)
}

export async function revenueBy(f: F, dim: 'category' | 'company' | 'country' | 'customer_type' | 'industry' | 'customer' | 'user' | 'region', limit = 50) {
  const p: unknown[] = [f.from, f.to]
  const [k, name] = {
    category: ['v.category_id::text', 'pc.name'], company: ['v.company_id::text', 'co.short_name'], country: ['v.country', 'v.country'], customer_type: ['v.customer_type', 'v.customer_type'],
    industry: ["coalesce(v.industry, 'Other')", "coalesce(v.industry, 'Other')"], customer: ['v.customer_id::text', 'c.legal_name'], user: ['v.user_id::text', 'u.full_name'],
    region: ["case when v.is_export then 'Export' else 'Domestic' end", "case when v.is_export then 'Export' else 'Domestic' end"],
  }[dim]
  return q(`select ${k} as k, ${name} as name, sum(v.revenue_inr)::float as v, count(distinct v.order_id)::int as orders
    from crm.v_revenue v join crm.customers c on c.id = v.customer_id join crm.users u on u.id = v.user_id join crm.product_categories pc on pc.id = v.category_id join crm.companies co on co.id = v.company_id
    where v.order_date between $1 and $2 and ${W(f, p, 'v.category_id', 'v.user_id')} group by 1, 2 order by 3 desc limit ${limit}`, p)
}

export async function pipelineByStage(f: F) {
  const p: unknown[] = []
  return q(`select stage, min(stage_seq) seq, count(distinct opportunity_id)::int n, sum(value_inr)::float v, sum(weighted_inr)::float w from crm.v_pipeline where is_open and ${W(f, p)} group by stage order by seq`, p)
}

export async function pipelineByCategory(f: F) {
  const p: unknown[] = []
  return q(`select category_id, sum(value_inr) filter (where is_open)::float as pipeline, sum(weighted_inr) filter (where is_open)::float as weighted,
      count(distinct opportunity_id) filter (where is_won)::int won, count(distinct opportunity_id) filter (where is_lost)::int lost
    from crm.v_pipeline where ${W(f, p)} group by 1`, p)
}

export async function forecast(f: F) {
  const p: unknown[] = []
  return q(`select to_char(date_trunc('month', greatest(expected_close, current_date)), 'YYYY-MM') as month, sum(weighted_inr)::float as weighted, sum(value_inr)::float as best
    from crm.v_pipeline where is_open and expected_close < date_trunc('month', current_date) + interval '6 months' and ${W(f, p)} group by 1 order by 1`, p)
}

export async function leadsMonthly(f: F, months = 12) {
  const p: unknown[] = [f.to, months - 1]
  return q(`with m as (select generate_series(date_trunc('month', $1::date) - make_interval(months => $2), date_trunc('month', $1::date), interval '1 month')::date as m)
    select to_char(m.m, 'YYYY-MM') as month, (select count(*) from crm.leads where date_trunc('month', created_at)::date = m.m and ${W(f, p, 'category_id', 'owner_id')})::int as leads,
      (select count(*) from crm.leads where date_trunc('month', created_at)::date = m.m and status in ('Qualified','Converted') and ${W(f, p, 'category_id', 'owner_id')})::int as qualified
    from m order by m.m`, p)
}

export async function leadSources(f: F) {
  const p: unknown[] = [f.from, f.to]
  return q(`select s.name, count(l.id)::int as leads, count(l.id) filter (where l.status = 'Converted')::int as converted, count(l.id) filter (where l.status in ('Qualified','Converted'))::int as qualified,
      coalesce((select sum(so.total_inr) from crm.sales_orders so join crm.opportunities o on o.id = so.opportunity_id join crm.leads l2 on l2.id = o.lead_id where l2.source_id = s.id and so.status <> 'Cancelled' and l2.created_at::date between $1 and $2), 0)::float as revenue
    from crm.lead_sources s left join crm.leads l on l.source_id = s.id and l.created_at::date between $1 and $2 and ${W(f, p, 'l.category_id', 'l.owner_id')}
    group by s.id, s.name having count(l.id) > 0 order by leads desc`, p)
}

export async function funnel(f: F) {
  const p: unknown[] = [f.from, f.to]
  const w = W(f, p, 'category_id', 'owner_id')
  return one(`select
      (select count(*) from crm.leads where created_at::date between $1 and $2 and ${w})::int as leads,
      (select count(*) from crm.leads where created_at::date between $1 and $2 and status in ('Engaged','Qualified','Converted') and ${w})::int as engaged,
      (select count(*) from crm.leads where created_at::date between $1 and $2 and status in ('Qualified','Converted') and ${w})::int as qualified,
      (select count(*) from crm.opportunities where created_at::date between $1 and $2 and ${w})::int as opps,
      (select count(distinct opportunity_id) from crm.quotations where opportunity_id in (select id from crm.opportunities where created_at::date between $1 and $2 and ${w}) and status not in ('Draft','Internal Review'))::int as quoted,
      (select count(*) from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where s.is_won and o.created_at::date between $1 and $2 and ${w})::int as won`, p)
}

export async function wonLost(f: F, months = 12) {
  const p: unknown[] = [f.to, months - 1]
  return q(`with m as (select generate_series(date_trunc('month', $1::date) - make_interval(months => $2), date_trunc('month', $1::date), interval '1 month')::date as m)
    select to_char(m.m, 'YYYY-MM') as month,
      coalesce((select sum(value_inr) from crm.v_pipeline where is_won and date_trunc('month', closed_at)::date = m.m and ${W(f, p)}), 0)::float as won,
      coalesce((select sum(value_inr) from crm.v_pipeline where is_lost and date_trunc('month', closed_at)::date = m.m and ${W(f, p)}), 0)::float as lost
    from m order by m.m`, p)
}

// One row per executive with every comparison metric (manager & MD tables, rankings)
export async function execTable(f: F) {
  const p: unknown[] = [f.from, f.to, f.cats]
  const cat = (c: string) => `($3::uuid[] is null or ${c} = any($3))`
  return q(`select u.id, u.full_name, u.avatar_color, u.title,
      coalesce((select sum(amount_inr) from crm.sales_targets t where t.user_id = u.id and t.month_start between date_trunc('month', $1::date)::date and $2::date and ${cat('t.category_id')}), 0)::float as target,
      coalesce((select sum(case when month_start + interval '1 month' <= current_date then amount_inr when month_start <= current_date then amount_inr * extract(day from current_date) / extract(day from (month_start + interval '1 month - 1 day')) else 0 end)
                from crm.sales_targets t where t.user_id = u.id and t.month_start between date_trunc('month', $1::date)::date and $2::date and ${cat('t.category_id')}), 0)::float as target_to_date,
      coalesce((select sum(revenue_inr) from crm.v_revenue r where r.user_id = u.id and r.order_date between $1 and $2 and ${cat('r.category_id')}), 0)::float as revenue,
      coalesce((select count(distinct order_id) from crm.v_revenue r where r.user_id = u.id and r.order_date between $1 and $2 and ${cat('r.category_id')}), 0)::int as orders,
      coalesce((select sum(value_inr) from crm.v_pipeline v where v.user_id = u.id and v.is_open and ${cat('v.category_id')}), 0)::float as pipeline,
      coalesce((select sum(weighted_inr) from crm.v_pipeline v where v.user_id = u.id and v.is_open and ${cat('v.category_id')}), 0)::float as weighted,
      (select count(distinct opportunity_id) from crm.v_pipeline v where v.user_id = u.id and v.is_open and ${cat('v.category_id')})::int as open_opps,
      (select count(distinct opportunity_id) from crm.v_pipeline v where v.user_id = u.id and v.is_won and v.closed_at::date between $1 and $2 and ${cat('v.category_id')})::int as won,
      (select count(distinct opportunity_id) from crm.v_pipeline v where v.user_id = u.id and v.is_lost and v.closed_at::date between $1 and $2 and ${cat('v.category_id')})::int as lost,
      (select count(*) from crm.opportunities o where o.owner_id = u.id and o.created_at::date between $1 and $2 and ${cat('o.category_id')})::int as opps_created,
      (select count(*) from crm.leads l where l.owner_id = u.id and l.created_at::date between $1 and $2 and ${cat('l.category_id')})::int as leads,
      (select count(*) from crm.leads l where l.owner_id = u.id and l.created_at::date between $1 and $2 and l.status in ('Qualified','Converted') and ${cat('l.category_id')})::int as qualified,
      (select count(*) from crm.activities a where a.owner_id = u.id and a.completed_at is null and a.due_at < now())::int as overdue,
      (select count(*) from crm.activities a where a.owner_id = u.id and a.completed_at is null)::int as pending,
      (select count(*) from crm.activities a where a.owner_id = u.id and a.due_at::date between greatest($1::date, current_date - 90) and least($2::date, current_date))::int as due_n,
      (select count(*) from crm.activities a where a.owner_id = u.id and a.due_at::date between greatest($1::date, current_date - 90) and least($2::date, current_date) and a.completed_at is not null and a.completed_at < a.due_at + interval '1 day')::int as on_time,
      (select count(*) from crm.activities a where a.owner_id = u.id and a.completed_at::date between $1 and $2)::int as activities_done,
      (select count(distinct r.customer_id) from crm.customer_category_relationships r where r.first_order_at between $1 and $2 and ${cat('r.category_id')}
         and exists (select 1 from crm.v_revenue x where x.customer_id = r.customer_id and x.user_id = u.id and x.order_date between $1 and $2)
         and not exists (select 1 from crm.customer_category_relationships r2 where r2.customer_id = r.customer_id and r2.first_order_at < $1))::int as new_customers
    from crm.users u where u.role_code = 'sales_exec' and u.is_active order by u.full_name`, p)
    .then((rows) => rows.map((r: any) => ({
      ...r,
      achievement: r.target ? (r.revenue / r.target) * 100 : 0,
      pace: r.target_to_date ? (r.revenue / r.target_to_date) * 100 : 0,
      conversion: r.won + r.lost ? (r.won / (r.won + r.lost)) * 100 : 0,
      avg_deal: r.orders ? r.revenue / r.orders : 0,
      compliance: r.due_n ? (r.on_time / r.due_n) * 100 : 100,
    })))
}

// Transparent, configurable ranking score (not lead volume): weights from app settings
export function rank(rows: any[], weights: Record<string, number>) {
  const max = (k: string) => Math.max(1, ...rows.map((r) => Number(r[k]) || 0))
  const m = { revenue: max('revenue'), pipeline: max('weighted'), new_customers: max('new_customers') }
  const total = Object.values(weights).reduce((a, b) => a + b, 0) || 1
  return rows.map((r) => {
    const parts = {
      achievement: Math.min(120, r.pace) / 120,
      revenue: r.revenue / m.revenue,
      conversion: r.conversion / 100,
      pipeline: r.weighted / m.pipeline,
      followup: r.compliance / 100,
      new_customers: r.new_customers / m.new_customers,
    } as Record<string, number>
    const score = Object.entries(weights).reduce((s, [k, w]) => s + (parts[k] || 0) * w, 0) / total * 100
    return { ...r, score, parts }
  }).sort((a, b) => b.score - a.score).map((r, i) => ({ ...r, rank: i + 1 }))
}

export async function categoryTargets(f: F) {
  const p: unknown[] = [f.from, f.to]
  return q(`select c.id, c.name, c.color,
      coalesce((select sum(amount_inr) from crm.sales_targets t where t.category_id = c.id and t.month_start between date_trunc('month', $1::date)::date and $2::date ${f.user ? `and t.user_id = $3` : ''}), 0)::float as target,
      coalesce((select sum(revenue_inr) from crm.v_revenue r where r.category_id = c.id and r.order_date between $1 and $2 ${f.user ? `and r.user_id = $3` : ''}), 0)::float as revenue,
      coalesce((select sum(value_inr) from crm.v_pipeline v where v.category_id = c.id and v.is_open ${f.user ? `and v.user_id = $3` : ''}), 0)::float as pipeline,
      coalesce((select sum(weighted_inr) from crm.v_pipeline v where v.category_id = c.id and v.is_open ${f.user ? `and v.user_id = $3` : ''}), 0)::float as weighted
    from crm.product_categories c where c.is_active ${f.cats ? `and c.id = any($${f.user ? 4 : 3}::uuid[])` : ''} order by c.sort`, f.user ? (f.cats ? [...p, f.user, f.cats] : [...p, f.user]) : f.cats ? [...p, f.cats] : p)
}

// Executive x category matrix (rule 5: compare all six individually and collectively across every category)
export async function execCategoryMatrix(f: F) {
  return q(`select u.id as user_id, u.full_name, c.id as category_id,
      coalesce((select sum(amount_inr) from crm.sales_targets t where t.user_id = u.id and t.category_id = c.id and t.month_start between date_trunc('month', $1::date)::date and $2::date), 0)::float as target,
      coalesce((select sum(revenue_inr) from crm.v_revenue r where r.user_id = u.id and r.category_id = c.id and r.order_date between $1 and $2), 0)::float as revenue,
      coalesce((select sum(weighted_inr) from crm.v_pipeline v where v.user_id = u.id and v.category_id = c.id and v.is_open), 0)::float as weighted
    from crm.users u cross join crm.product_categories c where u.role_code = 'sales_exec' and u.is_active and c.is_active and ($3::uuid[] is null or c.id = any($3)) order by u.full_name, c.sort`, [f.from, f.to, f.cats])
}

export async function alerts(f: F) {
  const s = await q(`select key, value from crm.app_settings where key in ('target_alert_pct','high_value_threshold_inr','stalled_days','followup_compliance_min','dormant_days')`)
  const set = Object.fromEntries(s.map((r: any) => [r.key, Number(r.value)]))
  const p: unknown[] = [set.high_value_threshold_inr]
  const w = W(f, p, 'o.category_id', 'o.owner_id')
  const [hv, overdue, approvals, lost, declining] = await Promise.all([
    q(`select o.id, o.code, o.title, round(o.value * crm.fx(o.currency, current_date))::float as v, extract(day from now() - coalesce(o.last_activity_at, o.created_at))::int as idle
       from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id where not s.is_won and not s.is_lost and o.value * crm.fx(o.currency, current_date) >= $1 and coalesce(o.last_activity_at, o.created_at) < now() - interval '14 days' and ${w} order by v desc limit 8`, p),
    (() => { const p2: unknown[] = []; const w2 = W(f, p2, 'o.category_id', 'o.owner_id')
      return q(`select o.id, o.code, o.title, o.expected_close, round(o.value * crm.fx(o.currency, current_date))::float as v from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id
       where not s.is_won and not s.is_lost and o.expected_close < current_date and ${w2} order by v desc limit 8`, p2) })(),
    q(`select qt.id, qt.number, qt.total, qt.currency, c.legal_name from crm.quotations qt join crm.customers c on c.id = qt.customer_id where qt.status = 'Approval Pending' and qt.is_latest order by qt.updated_at limit 8`),
    q(`select o.id, o.code, o.title, o.loss_reason, round(o.value * crm.fx(o.currency, current_date))::float as v from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id
       where s.is_lost and o.closed_at > now() - interval '45 days' and o.value * crm.fx(o.currency, current_date) >= $1 * 0.6 order by v desc limit 6`, [set.high_value_threshold_inr]),
    q(`select c.id, c.legal_name, a.v as recent, b.v as prior from crm.customers c
       join (select customer_id, sum(revenue_inr) v from crm.v_revenue where order_date > current_date - 90 group by 1) a on a.customer_id = c.id
       join (select customer_id, sum(revenue_inr) v from crm.v_revenue where order_date between current_date - 180 and current_date - 91 group by 1) b on b.customer_id = c.id
       where a.v < b.v * 0.6 and b.v > 500000 order by b.v - a.v desc limit 6`),
  ])
  return { settings: set, hv, overdue, approvals, lost, declining }
}

export async function customerIntel(f: F) {
  const p: unknown[] = [f.from, f.to]
  const w = W(f, p)
  return one(`select
      (select count(distinct customer_id) from crm.v_revenue where order_date between $1 and $2 and ${w})::int as buying,
      (select count(*) from (select customer_id from crm.v_revenue where order_date between $1 and $2 and ${w} group by 1 having count(distinct order_id) > 1) x)::int as repeat,
      (select count(*) from crm.customers c where c.status = 'Dormant')::int as dormant,
      (select coalesce(sum(v), 0) from (select sum(revenue_inr) v from crm.v_revenue where order_date between $1 and $2 and ${w} group by customer_id order by 1 desc limit 10) t)::float as top10,
      (select coalesce(sum(revenue_inr), 0) from crm.v_revenue where order_date between $1 and $2 and ${w})::float as total,
      (select count(*) from (select customer_id from crm.v_revenue where order_date between ($1::date - ($2::date - $1::date) - 1) and ($1::date - 1) and ${w} group by 1) prev
        where exists (select 1 from crm.v_revenue r where r.customer_id = prev.customer_id and r.order_date between $1 and $2))::int as retained,
      (select count(*) from (select customer_id from crm.v_revenue where order_date between ($1::date - ($2::date - $1::date) - 1) and ($1::date - 1) and ${w} group by 1) prev)::int as prev_buyers`, p)
}

export const DEFAULT_WEIGHTS = { achievement: 40, revenue: 20, conversion: 15, pipeline: 10, followup: 10, new_customers: 5 }
export async function weights(): Promise<Record<string, number>> {
  const r = await one<{ value: any }>(`select value from crm.app_settings where key = 'ranking_weights'`)
  return r?.value && typeof r.value === 'object' ? r.value : DEFAULT_WEIGHTS
}

// Revenue per executive per month (team trend comparison)
export async function execMonthly(f: F, months = 12) {
  const p: unknown[] = [f.to, months - 1]
  return q(`select to_char(date_trunc('month', order_date), 'YYYY-MM') as month, user_id, sum(revenue_inr)::float as v from crm.v_revenue
    where order_date >= date_trunc('month', $1::date) - make_interval(months => $2) and order_date <= $1::date and ${W(f, p)} group by 1, 2 order by 1`, p)
}
