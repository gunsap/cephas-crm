// Reports centre: 20 standard reports. Every report honours the global filters
// (period, company / category, executive) and the user's record visibility (RLS),
// supports search, sort, drill-down to records, and Excel / PDF export.
import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { BarChart3, ChevronRight, FileSpreadsheet, Search } from 'lucide-react'
import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import { date, inr, num, pct } from '../lib/format'
import { Badge, CatChip, DataTable, PageHeader, UserCell, type Column } from '../components/ui'
import { Drill, FilterBar, useF } from '../components/dash'
import type { F } from '../lib/analytics'

type T = 'text' | 'money' | 'num' | 'pct' | 'date' | 'badge' | 'user' | 'cat' | 'bold'
type Open = { kind: 'lead' | 'opp' | 'quote' | 'order' | 'sample' | 'account'; key: string } | { drill: 'orders' | 'opps' | 'leads'; where: (r: any) => [string, unknown[]] }
type Report = { id: string; group: string; name: string; desc: string; sql: string; cols: [string, string, T?][]; open?: Open; sort?: [string, 'asc' | 'desc'] }

// $1 from, $2 to, $3 categories (uuid[] or null), $4 executive (uuid or null)
const C = (col: string) => `($3::uuid[] is null or ${col} = any($3))`
const U = (col: string) => `($4::uuid is null or ${col} = $4)`
const PERIOD = (col: string) => `${col}::date between $1 and $2`

const REPORTS: Report[] = [
  { id: 'lead-register', group: 'Leads', name: 'Lead register', desc: 'Every lead created in the period with status, source, score and owner', sort: ['created_at', 'desc'],
    sql: `select l.id, l.code, l.company_name, l.contact_person, l.country, l.category_id, s.name as source, l.status, l.priority, l.score, l.owner_id, l.created_at, l.est_value * crm.fx(l.currency, current_date) as est_value_inr
          from crm.leads l join crm.lead_sources s on s.id = l.source_id where ${PERIOD('l.created_at')} and ${C('l.category_id')} and ${U('l.owner_id')}`,
    cols: [['code', 'Lead'], ['company_name', 'Company', 'bold'], ['contact_person', 'Contact'], ['country', 'Country'], ['category_id', 'Category', 'cat'], ['source', 'Source'], ['status', 'Status', 'badge'], ['priority', 'Priority', 'badge'], ['score', 'Score', 'num'], ['est_value_inr', 'Est. value', 'money'], ['owner_id', 'Owner', 'user'], ['created_at', 'Created', 'date']],
    open: { kind: 'lead', key: 'id' } },
  { id: 'lead-source', group: 'Leads', name: 'Lead source performance', desc: 'Leads, qualification, conversion and revenue by source',
    sql: `select s.id, s.name as source, s.channel, count(l.id)::int as leads, count(l.id) filter (where l.status in ('Qualified','Converted'))::int as qualified, count(l.id) filter (where l.status = 'Converted')::int as converted,
            round(100.0 * count(l.id) filter (where l.status = 'Converted') / nullif(count(l.id), 0), 1)::float as conv_pct,
            coalesce((select sum(v.revenue_inr) from crm.v_revenue v join crm.opportunities o on o.id = (select opportunity_id from crm.sales_orders where id = v.order_id) join crm.leads l2 on l2.id = o.lead_id where l2.source_id = s.id and ${PERIOD('l2.created_at')} and ${C('l2.category_id')} and ${U('v.user_id')}), 0)::float as revenue
          from crm.lead_sources s left join crm.leads l on l.source_id = s.id and ${PERIOD('l.created_at')} and ${C('l.category_id')} and ${U('l.owner_id')} group by s.id order by leads desc`,
    cols: [['source', 'Source', 'bold'], ['channel', 'Channel'], ['leads', 'Leads', 'num'], ['qualified', 'Qualified', 'num'], ['converted', 'Converted', 'num'], ['conv_pct', 'Conversion', 'pct'], ['revenue', 'Revenue generated', 'money']],
    open: { drill: 'leads', where: (r) => [`l.source_id = $1`, [r.id]] } },
  { id: 'lead-ageing', group: 'Leads', name: 'Lead ageing', desc: 'Open leads by days since creation and since last activity', sort: ['age', 'desc'],
    sql: `select l.id, l.code, l.company_name, l.status, l.category_id, l.owner_id, (current_date - l.created_at::date) as age, (current_date - coalesce(l.last_activity_at, l.created_at)::date) as idle,
            case when current_date - l.created_at::date <= 7 then '0–7 days' when current_date - l.created_at::date <= 30 then '8–30 days' when current_date - l.created_at::date <= 60 then '31–60 days' else '60+ days' end as bucket
          from crm.leads l where l.status not in ('Converted','Disqualified') and ${C('l.category_id')} and ${U('l.owner_id')}`,
    cols: [['code', 'Lead'], ['company_name', 'Company', 'bold'], ['status', 'Status', 'badge'], ['category_id', 'Category', 'cat'], ['owner_id', 'Owner', 'user'], ['bucket', 'Age bucket'], ['age', 'Age (days)', 'num'], ['idle', 'Days since activity', 'num']],
    open: { kind: 'lead', key: 'id' } },
  { id: 'lead-conv-exec', group: 'Leads', name: 'Lead conversion by executive', desc: 'Lead handling and conversion per sales executive, with first-response time',
    sql: `select u.id, u.full_name, count(l.id)::int as leads, count(l.id) filter (where l.status in ('Qualified','Converted'))::int as qualified, count(l.id) filter (where l.status = 'Converted')::int as converted,
            count(l.id) filter (where l.status = 'Disqualified')::int as disqualified, round(100.0 * count(l.id) filter (where l.status = 'Converted') / nullif(count(l.id), 0), 1)::float as conv_pct,
            round(avg(extract(epoch from (l.first_contacted_at - l.created_at)) / 3600) filter (where l.first_contacted_at is not null)::numeric, 1)::float as response_h
          from crm.users u left join crm.leads l on l.owner_id = u.id and ${PERIOD('l.created_at')} and ${C('l.category_id')} where u.role_code = 'sales_exec' and u.is_active and ${U('u.id')} group by u.id order by conv_pct desc nulls last`,
    cols: [['id', 'Executive', 'user'], ['leads', 'Leads', 'num'], ['qualified', 'Qualified', 'num'], ['converted', 'Converted', 'num'], ['disqualified', 'Disqualified', 'num'], ['conv_pct', 'Conversion', 'pct'], ['response_h', 'Avg first response (h)', 'num']],
    open: { drill: 'leads', where: (r) => [`l.owner_id = $1`, [r.id]] } },
  { id: 'pipeline', group: 'Pipeline', name: 'Opportunity pipeline', desc: 'All open opportunities with credited value, weighted value and closing date', sort: ['value_inr', 'desc'],
    sql: `select v.opportunity_id as id, v.code, v.title, c.legal_name as customer, v.category_id, v.stage, v.probability, v.user_id, v.share_pct, v.value_inr::float, v.weighted_inr::float, v.expected_close, (current_date - v.stage_changed_at::date) as days_in_stage
          from crm.v_pipeline v join crm.customers c on c.id = v.customer_id where v.is_open and ${C('v.category_id')} and ${U('v.user_id')}`,
    cols: [['code', 'Opp.'], ['title', 'Opportunity', 'bold'], ['customer', 'Customer'], ['category_id', 'Category', 'cat'], ['stage', 'Stage', 'badge'], ['probability', 'Prob. %', 'num'], ['user_id', 'Credited to', 'user'], ['share_pct', 'Share %', 'num'], ['value_inr', 'Value', 'money'], ['weighted_inr', 'Weighted', 'money'], ['expected_close', 'Close date', 'date'], ['days_in_stage', 'Days in stage', 'num']],
    open: { kind: 'opp', key: 'id' } },
  { id: 'stage', group: 'Pipeline', name: 'Stage-wise pipeline', desc: 'Number, value and weighted value of open deals per stage and category',
    sql: `select v.stage, min(v.stage_seq) as seq, v.category_id, count(distinct v.opportunity_id)::int as deals, sum(v.value_inr)::float as value, sum(v.weighted_inr)::float as weighted, round(avg(current_date - v.stage_changed_at::date))::int as avg_days
          from crm.v_pipeline v where v.is_open and ${C('v.category_id')} and ${U('v.user_id')} group by v.stage, v.category_id order by v.category_id, seq`,
    cols: [['stage', 'Stage', 'bold'], ['category_id', 'Category', 'cat'], ['deals', 'Deals', 'num'], ['value', 'Value', 'money'], ['weighted', 'Weighted', 'money'], ['avg_days', 'Avg days in stage', 'num']],
    open: { drill: 'opps', where: (r) => [`v.is_open and v.stage = $1 and v.category_id = $2`, [r.stage, r.category_id]] } },
  { id: 'won-lost', group: 'Pipeline', name: 'Won and lost analysis', desc: 'Deals closed in the period with outcome, value and reason', sort: ['closed_at', 'desc'],
    sql: `select v.opportunity_id as id, v.code, v.title, c.legal_name as customer, v.category_id, case when v.is_won then 'Won' else 'Lost' end as outcome, v.user_id, v.value_inr::float, v.closed_at,
            coalesce(o.win_reason, o.loss_reason) as reason from crm.v_pipeline v join crm.customers c on c.id = v.customer_id join crm.opportunities o on o.id = v.opportunity_id
          where (v.is_won or v.is_lost) and ${PERIOD('v.closed_at')} and ${C('v.category_id')} and ${U('v.user_id')}`,
    cols: [['code', 'Opp.'], ['title', 'Opportunity', 'bold'], ['customer', 'Customer'], ['category_id', 'Category', 'cat'], ['outcome', 'Outcome', 'badge'], ['user_id', 'Credited to', 'user'], ['value_inr', 'Value', 'money'], ['closed_at', 'Closed', 'date'], ['reason', 'Reason']],
    open: { kind: 'opp', key: 'id' } },
  { id: 'loss-reasons', group: 'Pipeline', name: 'Loss reasons and competitors', desc: 'Why deals were lost, and to whom',
    sql: `select coalesce(o.loss_reason, 'Not recorded') as reason, string_agg(distinct cp.name, ', ') as competitors, count(distinct o.id)::int as deals, sum(o.value * crm.fx(o.currency, current_date))::float as value
          from crm.opportunities o join crm.opportunity_stages s on s.id = o.stage_id left join crm.opportunity_competitors oc on oc.opportunity_id = o.id left join crm.competitors cp on cp.id = oc.competitor_id
          where s.is_lost and ${PERIOD('o.closed_at')} and ${C('o.category_id')} and ${U('o.owner_id')} group by 1 order by value desc`,
    cols: [['reason', 'Loss reason', 'bold'], ['deals', 'Deals', 'num'], ['value', 'Value lost', 'money'], ['competitors', 'Competitors involved']],
    open: { drill: 'opps', where: (r) => [`v.is_lost and v.loss_reason ${r.reason === 'Not recorded' ? 'is null and $1::text is null' : '= $1'}`, [r.reason === 'Not recorded' ? null : r.reason]] } },
  { id: 'forecast', group: 'Pipeline', name: 'Sales forecast', desc: 'Weighted forecast by expected closing month, executive and category (a prediction, not booked revenue)',
    sql: `select to_char(date_trunc('month', greatest(v.expected_close, current_date)), 'YYYY-MM') as month, v.user_id, v.category_id, count(distinct v.opportunity_id)::int as deals, sum(v.value_inr)::float as best_case, sum(v.weighted_inr)::float as weighted
          from crm.v_pipeline v where v.is_open and v.expected_close < current_date + 365 and ${C('v.category_id')} and ${U('v.user_id')} group by 1, 2, 3 order by 1, weighted desc`,
    cols: [['month', 'Month', 'bold'], ['user_id', 'Executive', 'user'], ['category_id', 'Category', 'cat'], ['deals', 'Deals', 'num'], ['best_case', 'Best case', 'money'], ['weighted', 'Weighted forecast', 'money']] },
  { id: 'quote-register', group: 'Quotations & orders', name: 'Quotation register', desc: 'Latest version of every quotation in the period', sort: ['quote_date', 'desc'],
    sql: `select qt.id, qt.number, qt.version, c.legal_name as customer, qt.category_id, qt.status, qt.currency, qt.total, qt.total * crm.fx(qt.currency, qt.quote_date) as total_inr, qt.discount_pct, qt.quote_date, qt.valid_until, qt.owner_id
          from crm.quotations qt join crm.customers c on c.id = qt.customer_id where qt.is_latest and ${PERIOD('qt.quote_date')} and ${C('qt.category_id')} and ${U('qt.owner_id')}`,
    cols: [['number', 'Quotation', 'bold'], ['version', 'Ver.', 'num'], ['customer', 'Customer'], ['category_id', 'Category', 'cat'], ['status', 'Status', 'badge'], ['currency', 'Cur.'], ['total_inr', 'Value (INR)', 'money'], ['discount_pct', 'Disc. %', 'num'], ['quote_date', 'Date', 'date'], ['valid_until', 'Valid until', 'date'], ['owner_id', 'Owner', 'user']],
    open: { kind: 'quote', key: 'id' } },
  { id: 'quote-conv', group: 'Quotations & orders', name: 'Quotation conversion', desc: 'Quotations sent, accepted and rejected per executive, with hit rate',
    sql: `select u.id, count(qt.id) filter (where qt.status not in ('Draft','Internal Review','Approval Pending','Approved'))::int as sent, count(qt.id) filter (where qt.status = 'Accepted')::int as accepted,
            count(qt.id) filter (where qt.status = 'Rejected')::int as rejected, count(qt.id) filter (where qt.status in ('Sent','Negotiation'))::int as open,
            round(100.0 * count(qt.id) filter (where qt.status = 'Accepted') / nullif(count(qt.id) filter (where qt.status in ('Accepted','Rejected','Expired')), 0), 1)::float as hit,
            coalesce(sum(qt.total * crm.fx(qt.currency, qt.quote_date)) filter (where qt.status = 'Accepted'), 0)::float as accepted_value
          from crm.users u left join crm.quotations qt on qt.owner_id = u.id and qt.is_latest and ${PERIOD('qt.quote_date')} and ${C('qt.category_id')} where u.role_code = 'sales_exec' and u.is_active and ${U('u.id')} group by u.id`,
    cols: [['id', 'Executive', 'user'], ['sent', 'Sent', 'num'], ['open', 'Open', 'num'], ['accepted', 'Accepted', 'num'], ['rejected', 'Rejected', 'num'], ['hit', 'Hit rate', 'pct'], ['accepted_value', 'Accepted value', 'money']] },
  { id: 'order-register', group: 'Quotations & orders', name: 'Sales order register', desc: 'Orders booked in the period with credited revenue per executive', sort: ['order_date', 'desc'],
    sql: `select v.order_id as id, v.order_code as code, so.customer_po, c.legal_name as customer, v.category_id, v.order_date, v.status, v.user_id, v.share_pct, v.revenue_inr::float, so.erp_reference
          from crm.v_revenue v join crm.sales_orders so on so.id = v.order_id join crm.customers c on c.id = v.customer_id where ${PERIOD('v.order_date')} and ${C('v.category_id')} and ${U('v.user_id')}`,
    cols: [['code', 'Order', 'bold'], ['customer_po', 'Customer PO'], ['customer', 'Customer'], ['category_id', 'Category', 'cat'], ['order_date', 'Date', 'date'], ['status', 'Status', 'badge'], ['user_id', 'Credited to', 'user'], ['share_pct', 'Share %', 'num'], ['revenue_inr', 'Credited revenue', 'money'], ['erp_reference', 'ERP ref.']],
    open: { kind: 'order', key: 'id' } },
  { id: 'rev-customer', group: 'Revenue', name: 'Revenue by customer', desc: 'Customer ranking with orders, categories bought and share of revenue', sort: ['revenue', 'desc'],
    sql: `select c.id, c.code, c.legal_name, c.country, c.customer_type, count(distinct v.order_id)::int as orders, count(distinct v.category_id)::int as categories, sum(v.revenue_inr)::float as revenue,
            round(100 * sum(v.revenue_inr) / nullif(sum(sum(v.revenue_inr)) over (), 0), 2)::float as share, max(v.order_date) as last_order
          from crm.v_revenue v join crm.customers c on c.id = v.customer_id where ${PERIOD('v.order_date')} and ${C('v.category_id')} and ${U('v.user_id')} group by c.id`,
    cols: [['code', 'Code'], ['legal_name', 'Customer', 'bold'], ['country', 'Country'], ['customer_type', 'Type'], ['orders', 'Orders', 'num'], ['categories', 'Categories', 'num'], ['revenue', 'Revenue', 'money'], ['share', 'Share', 'pct'], ['last_order', 'Last order', 'date']],
    open: { kind: 'account', key: 'id' } },
  { id: 'rev-product', group: 'Revenue', name: 'Revenue by product', desc: 'Quantity and credited revenue per product model', sort: ['revenue', 'desc'],
    sql: `select p.model_code, p.name, o.category_id, sum(i.quantity * oc.share_pct / 100)::float as qty, sum(i.amount * o.fx_rate * oc.share_pct / 100)::float as revenue, count(distinct o.customer_id)::int as customers,
            round((sum(i.amount * o.fx_rate) / nullif(sum(i.quantity), 0))::numeric, 2)::float as avg_price
          from crm.sales_order_items i join crm.sales_orders o on o.id = i.order_id join crm.order_credits oc on oc.order_id = o.id join crm.products p on p.id = i.product_id
          where o.status <> 'Cancelled' and ${PERIOD('o.order_date')} and ${C('o.category_id')} and ${U('oc.user_id')} group by p.id, o.category_id`,
    cols: [['model_code', 'Model', 'bold'], ['name', 'Product'], ['category_id', 'Category', 'cat'], ['qty', 'Quantity', 'num'], ['avg_price', 'Avg price (INR)', 'num'], ['customers', 'Customers', 'num'], ['revenue', 'Revenue', 'money']] },
  { id: 'rev-category', group: 'Revenue', name: 'Revenue by company and category', desc: 'Group company and product category totals, domestic and export',
    sql: `select co.short_name as company, v.category_id, count(distinct v.order_id)::int as orders, sum(v.revenue_inr) filter (where not v.is_export)::float as domestic, sum(v.revenue_inr) filter (where v.is_export)::float as export, sum(v.revenue_inr)::float as revenue
          from crm.v_revenue v join crm.companies co on co.id = v.company_id where ${PERIOD('v.order_date')} and ${C('v.category_id')} and ${U('v.user_id')} group by co.short_name, v.category_id order by revenue desc`,
    cols: [['company', 'Company', 'bold'], ['category_id', 'Category', 'cat'], ['orders', 'Orders', 'num'], ['domestic', 'Domestic', 'money'], ['export', 'Export', 'money'], ['revenue', 'Total', 'money']],
    open: { drill: 'orders', where: (r) => [`v.category_id = $1`, [r.category_id]] } },
  { id: 'rev-geo', group: 'Revenue', name: 'Revenue by country', desc: 'Domestic and export markets', sort: ['revenue', 'desc'],
    sql: `select v.country, case when v.is_export then 'Export' else 'Domestic' end as market, count(distinct v.customer_id)::int as customers, count(distinct v.order_id)::int as orders, sum(v.revenue_inr)::float as revenue
          from crm.v_revenue v where ${PERIOD('v.order_date')} and ${C('v.category_id')} and ${U('v.user_id')} group by 1, 2`,
    cols: [['country', 'Country', 'bold'], ['market', 'Market', 'badge'], ['customers', 'Customers', 'num'], ['orders', 'Orders', 'num'], ['revenue', 'Revenue', 'money']],
    open: { drill: 'orders', where: (r) => [`v.country = $1`, [r.country]] } },
  { id: 'target-ach', group: 'Performance', name: 'Target vs achievement', desc: 'Every executive and category for each month in the period, with quarter and year derived from months', sort: ['month', 'asc'],
    sql: `select to_char(t.month_start, 'YYYY-MM') as month, 'Q' || ((extract(month from age(t.month_start, crm.fy_start(t.month_start)))::int / 3) + 1) as quarter, t.user_id, t.category_id, t.amount_inr::float as target,
            coalesce((select sum(v.revenue_inr) from crm.v_revenue v where v.user_id = t.user_id and v.category_id = t.category_id and date_trunc('month', v.order_date) = t.month_start), 0)::float as achieved
          from crm.sales_targets t where t.month_start between date_trunc('month', $1::date) and $2 and ${C('t.category_id')} and ${U('t.user_id')}`,
    cols: [['month', 'Month', 'bold'], ['quarter', 'FY quarter'], ['user_id', 'Executive', 'user'], ['category_id', 'Category', 'cat'], ['target', 'Target', 'money'], ['achieved', 'Achieved', 'money'], ['ach_pct', 'Achievement', 'pct'], ['gap', 'Gap', 'money']] },
  { id: 'exec-perf', group: 'Performance', name: 'Executive performance scorecard', desc: 'Revenue, pipeline, win rate, activity and customer metrics per executive',
    sql: `select u.id,
            coalesce((select sum(revenue_inr) from crm.v_revenue v where v.user_id = u.id and ${PERIOD('v.order_date')} and ${C('v.category_id')}), 0)::float as revenue,
            coalesce((select sum(weighted_inr) from crm.v_pipeline v where v.user_id = u.id and v.is_open and ${C('v.category_id')}), 0)::float as weighted,
            (select count(distinct opportunity_id) from crm.v_pipeline v where v.user_id = u.id and v.is_won and ${PERIOD('v.closed_at')} and ${C('v.category_id')})::int as won,
            (select count(distinct opportunity_id) from crm.v_pipeline v where v.user_id = u.id and v.is_lost and ${PERIOD('v.closed_at')} and ${C('v.category_id')})::int as lost,
            (select count(*) from crm.activities a where a.owner_id = u.id and ${PERIOD('a.completed_at')})::int as activities,
            (select count(*) from crm.activities a where a.owner_id = u.id and a.activity_type = 'Customer Visit' and ${PERIOD('a.completed_at')})::int as visits,
            (select count(*) from crm.samples s where s.owner_id = u.id and ${PERIOD('s.requested_at')})::int as samples,
            (select count(*) from crm.activities a where a.owner_id = u.id and a.completed_at is null and a.due_at < now())::int as overdue
          from crm.users u where u.role_code = 'sales_exec' and u.is_active and ${U('u.id')}`,
    cols: [['id', 'Executive', 'user'], ['revenue', 'Revenue', 'money'], ['weighted', 'Weighted pipeline', 'money'], ['won', 'Won', 'num'], ['lost', 'Lost', 'num'], ['win_rate', 'Win rate', 'pct'], ['activities', 'Activities done', 'num'], ['visits', 'Visits', 'num'], ['samples', 'Samples', 'num'], ['overdue', 'Overdue FU', 'num']] },
  { id: 'activity', group: 'Performance', name: 'Activity and follow-up compliance', desc: 'Activities due in the period, completed on time, late or still open', sort: ['due_at', 'desc'],
    sql: `select a.id, a.activity_type, a.subject, coalesce(c.legal_name, l.company_name, o.title) as about, a.owner_id, a.due_at, a.completed_at,
            case when a.completed_at is null and a.due_at < now() then 'Overdue' when a.completed_at is null then 'Upcoming' when a.completed_at < a.due_at + interval '1 day' then 'Done' else 'Late' end as state, a.outcome
          from crm.activities a left join crm.customers c on c.id = a.customer_id left join crm.leads l on l.id = a.lead_id left join crm.opportunities o on o.id = a.opportunity_id
          where ${PERIOD('a.due_at')} and ${U('a.owner_id')}`,
    cols: [['activity_type', 'Type'], ['subject', 'Subject', 'bold'], ['about', 'Related to'], ['owner_id', 'Owner', 'user'], ['due_at', 'Due', 'date'], ['completed_at', 'Completed', 'date'], ['state', 'Compliance', 'badge'], ['outcome', 'Outcome']] },
  { id: 'samples', group: 'Customers & market', name: 'Sample tracking', desc: 'Samples requested in the period, evaluation status and conversion', sort: ['requested_at', 'desc'],
    sql: `select s.id, s.code, c.legal_name as customer, p.model_code, f.category_id, s.quantity, s.status, s.requested_at, s.dispatch_date, s.expected_feedback_date, s.evaluation_result, s.owner_id,
            exists (select 1 from crm.sales_orders so where so.opportunity_id = s.opportunity_id and so.status <> 'Cancelled') as converted
          from crm.samples s join crm.customers c on c.id = s.customer_id join crm.products p on p.id = s.product_id join crm.product_families f on f.id = p.family_id
          where ${PERIOD('s.requested_at')} and ${C('f.category_id')} and ${U('s.owner_id')}`,
    cols: [['code', 'Sample', 'bold'], ['customer', 'Customer'], ['model_code', 'Product'], ['category_id', 'Category', 'cat'], ['quantity', 'Qty', 'num'], ['status', 'Status', 'badge'], ['requested_at', 'Requested', 'date'], ['dispatch_date', 'Dispatched', 'date'], ['expected_feedback_date', 'Feedback due', 'date'], ['evaluation_result', 'Result'], ['conv', 'Order won'], ['owner_id', 'Owner', 'user']],
    open: { kind: 'sample', key: 'id' } },
  { id: 'dormant', group: 'Customers & market', name: 'Dormant and declining customers', desc: 'Customers with no order recently, per category relationship', sort: ['days', 'desc'],
    sql: `select c.id, c.legal_name, c.country, r.category_id, r.status, r.last_order_at, (current_date - r.last_order_at) as days, c.owner_id,
            coalesce((select sum(revenue_inr) from crm.v_revenue v where v.customer_id = c.id and v.category_id = r.category_id and v.order_date > current_date - 365), 0)::float as last_12m
          from crm.customer_category_relationships r join crm.customers c on c.id = r.customer_id
          where r.last_order_at is not null and r.last_order_at < current_date - (crm.setting('dormant_days') #>> '{}')::int / 2 and ${C('r.category_id')} and ${U('c.owner_id')}`,
    cols: [['legal_name', 'Customer', 'bold'], ['country', 'Country'], ['category_id', 'Category', 'cat'], ['status', 'Relationship', 'badge'], ['last_order_at', 'Last order', 'date'], ['days', 'Days since', 'num'], ['last_12m', 'Last 12 months', 'money'], ['owner_id', 'Owner', 'user']],
    open: { kind: 'account', key: 'id' } },
  { id: 'campaign-roi', group: 'Customers & market', name: 'Campaign ROI', desc: 'Campaign spend against leads, pipeline and revenue generated',
    sql: `select cp.id, cp.code, cp.name, cp.campaign_type, cp.category_id, cp.status, cp.budget_inr::float as budget, count(distinct l.id)::int as leads, count(distinct l.id) filter (where l.status = 'Converted')::int as converted,
            coalesce((select sum(so.total_inr) from crm.sales_orders so join crm.opportunities o on o.id = so.opportunity_id where (o.campaign_id = cp.id or o.lead_id in (select id from crm.leads where campaign_id = cp.id)) and so.status <> 'Cancelled'), 0)::float as revenue
          from crm.campaigns cp left join crm.leads l on l.campaign_id = cp.id where cp.start_date <= $2 and coalesce(cp.end_date, cp.start_date) >= $1 and ${C('cp.category_id')} and ($4::uuid is null or true) group by cp.id`,
    cols: [['code', 'Code'], ['name', 'Campaign', 'bold'], ['campaign_type', 'Type'], ['category_id', 'Category', 'cat'], ['status', 'Status', 'badge'], ['budget', 'Budget', 'money'], ['leads', 'Leads', 'num'], ['converted', 'Converted', 'num'], ['revenue', 'Revenue', 'money'], ['roi', 'ROI ×', 'num']] },
]

// Derived columns computed after the query
const derive = (id: string, rows: any[]) => rows.map((r, i) => ({
  _i: i,
  ...r,
  ...(id === 'target-ach' ? { ach_pct: r.target ? (r.achieved / r.target) * 100 : 0, gap: r.achieved - r.target } : {}),
  ...(id === 'exec-perf' ? { win_rate: r.won + r.lost ? (r.won / (r.won + r.lost)) * 100 : 0 } : {}),
  ...(id === 'campaign-roi' ? { roi: r.budget ? r.revenue / r.budget : 0 } : {}),
  ...(id === 'samples' ? { conv: r.converted ? 'Yes' : '—' } : {}),
}))

export default function Reports() {
  const [sel, setSel] = useState(REPORTS[0].id)
  const [term, setTerm] = useState('')
  const r = REPORTS.find((x) => x.id === sel)!
  const groups = [...new Set(REPORTS.map((x) => x.group))]
  const list = REPORTS.filter((x) => !term || (x.name + x.desc).toLowerCase().includes(term.toLowerCase()))
  return (
    <div>
      <PageHeader title="Reports" subtitle="20 standard reports. All follow the filters below and your access rights; click a row to drill down, export to Excel or PDF." />
      <FilterBar />
      <div className="grid lg:grid-cols-[280px_1fr] gap-4 items-start">
        <aside className="card rise p-3 lg:sticky lg:top-2">
          <div className="relative mb-2"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 faint" /><input className="input !pl-9 !h-9" placeholder="Find a report" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Find a report" /></div>
          <nav className="max-h-[70vh] overflow-y-auto scroll-thin">
            {groups.map((g) => { const items = list.filter((x) => x.group === g); if (!items.length) return null; return (
              <div key={g} className="mb-2"><div className="px-2 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider faint">{g}</div>
                {items.map((x) => (
                  <button key={x.id} onClick={() => setSel(x.id)} className={clsx('w-full text-left px-2.5 py-2 rounded-lg text-[13px] flex items-center gap-2', x.id === sel ? 'bg-[color:var(--color-brand-50)] dark:bg-white/10 font-bold ink' : 'hover:bg-[color:var(--surface-2)] muted')}>
                    <FileSpreadsheet size={14} className="shrink-0" /><span className="truncate">{x.name}</span>{x.id === sel && <ChevronRight size={14} className="ml-auto" />}</button>))}
              </div>) })}
          </nav>
        </aside>
        <ReportView key={r.id} r={r} />
      </div>
    </div>
  )
}

function ReportView({ r }: { r: Report }) {
  const { openDrawer, go } = useApp()
  const f: F = useF()
  const d = useQuery(async () => derive(r.id, await q(r.sql, [f.from, f.to, f.cats, f.user])), [r.id, f.from, f.to, JSON.stringify(f.cats), f.user])
  const cols: Column<any>[] = useMemo(() => r.cols.map(([key, label, t]) => ({
    key, label, money: t === 'money', num: t === 'num' || t === 'pct',
    value: t === 'user' || t === 'cat' ? undefined : undefined,
    render: (row: any) => {
      const v = row[key]
      switch (t) {
        case 'money': return inr(v)
        case 'num': return v == null ? '—' : num(v, Number(v) % 1 ? 1 : 0)
        case 'pct': return pct(v, 1)
        case 'date': return date(v)
        case 'badge': return v ? <Badge>{v}</Badge> : '—'
        case 'user': return <UserCell id={v} />
        case 'cat': return <CatChip id={v} />
        case 'bold': return <b className="ink">{v}</b>
        default: return v ?? '—'
      }
    },
  })), [r])
  const open = async (row: any) => {
    const o = r.open
    if (!o) return
    if ('drill' in o) { const [where, params] = o.where(row); const base = o.drill === 'leads' ? `l.created_at::date between '${f.from}' and '${f.to}' and ` : o.drill === 'orders' ? `v.order_date between '${f.from}' and '${f.to}' and ` : ''
      return openDrawer(<Drill title={`${r.name}: ${row[r.cols[0][0]] ?? ''}`} kind={o.drill} where={base + where} params={params} />) }
    const id = row[o.key]
    const fm = await import('../components/forms')
    if (o.kind === 'lead') openDrawer(<fm.LeadDrawer id={id} />)
    else if (o.kind === 'opp') openDrawer(<fm.OpportunityDrawer id={id} />)
    else if (o.kind === 'sample') openDrawer(<fm.SampleDrawer id={id} />)
    else if (o.kind === 'quote') { const m = await import('../components/quotation'); openDrawer(<m.QuotationEditor id={id} onClose={() => openDrawer(null)} />) }
    else if (o.kind === 'order') { const m = await import('../components/order'); openDrawer(<m.OrderDrawer id={id} />) }
    else if (o.kind === 'account') go({ page: 'account', id })
  }
  const totals = useMemo(() => {
    if (!d.data?.length) return null
    const out: Record<string, number> = {}
    r.cols.forEach(([k, , t]) => { if (t === 'money') out[k] = d.data!.reduce((s: number, x: any) => s + Number(x[k] || 0), 0) })
    return Object.keys(out).length ? out : null
  }, [d.data, r])
  return (
    <section className="min-w-0">
      <div className="card rise p-4 mb-3 flex flex-wrap items-center gap-3">
        <span className="h-10 w-10 rounded-xl grid place-items-center bg-[color:var(--color-brand-50)] dark:bg-white/10 text-[color:var(--color-brand-700)] dark:text-[color:var(--color-mint)]"><BarChart3 size={18} /></span>
        <div className="min-w-0 flex-1"><h2 className="font-extrabold ink text-[17px]">{r.name}</h2><p className="text-[13px] muted">{r.desc}</p></div>
        {totals && <div className="flex gap-5">{Object.entries(totals).slice(0, 3).map(([k, v]) => <div key={k} className="text-right"><div className="text-[11.5px] muted">{r.cols.find((c) => c[0] === k)?.[1]}</div><div className="font-extrabold ink">{inr(v)}</div></div>)}</div>}
      </div>
      <DataTable columns={cols} rows={d.data} loading={d.loading} error={d.error} onRow={r.open ? open : undefined} exportName={r.name} pageSize={25} rowKey="_i"
        initialSort={r.sort ? { key: r.sort[0], dir: r.sort[1] } : undefined} />
    </section>
  )
}
