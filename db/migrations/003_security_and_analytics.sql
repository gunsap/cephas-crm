-- =====================================================================
-- Row-level security (record visibility), grants, and analytic views.
-- All analytics read through credit-based views so revenue and pipeline
-- are attributed by sales-credit share and never double counted:
--   sum over executives of credited revenue  ==  group revenue.
-- Views are security_invoker, so every dashboard respects RLS.
-- =====================================================================
set search_path = crm, public, extensions;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_app') then create role crm_app nologin; end if;
end $$;

grant usage on schema crm to crm_app;
grant select, insert, update, delete on all tables in schema crm to crm_app;
grant usage, select on all sequences in schema crm to crm_app;
grant execute on all functions in schema crm to crm_app;
revoke insert, update, delete on crm.audit_log, crm.target_revisions, crm.integration_outbox, crm.sessions from crm_app;
revoke select on crm.sessions from crm_app;
revoke select (password_hash) on crm.users from crm_app;
grant execute on all functions in schema public to crm_app;

-- ---------------------------------------------------------------------
-- Reference / master data: readable by all users, writable by admins
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['companies','business_units','roles','permissions','role_permissions','product_categories','product_families',
                           'attribute_definitions','products','product_variants','lead_sources','opportunity_stages','competitors',
                           'currencies','exchange_rates','app_settings'] loop
    execute format('alter table crm.%I enable row level security', t);
    execute format('create policy read_all on crm.%I for select using (true)', t);
    execute format('create policy admin_write on crm.%I for all using (crm.has_perm(''admin.masters'')) with check (crm.has_perm(''admin.masters''))', t);
  end loop;
end $$;
-- Executives may add competitor intelligence
create policy sales_add on crm.competitors for insert with check (crm.has_perm('opportunities.manage'));

-- ---------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------
alter table crm.users enable row level security;
create policy read_all on crm.users for select using (true);
create policy admin_write on crm.users for all using (crm.has_perm('admin.users')) with check (crm.has_perm('admin.users'));

-- ---------------------------------------------------------------------
-- Owner-based transactional records
-- ---------------------------------------------------------------------
alter table crm.customers enable row level security;
create policy sel on crm.customers for select using (crm.can_see_user(owner_id) or crm.customer_visible(id));
create policy ins on crm.customers for insert with check (crm.has_perm('customers.create') and crm.can_see_user(owner_id));
create policy upd on crm.customers for update using (crm.has_perm('customers.edit') and crm.customer_visible(id));
create policy del on crm.customers for delete using (crm.has_perm('records.delete'));

alter table crm.customer_contacts enable row level security;
create policy sel on crm.customer_contacts for select using (crm.customer_visible(customer_id));
create policy wr on crm.customer_contacts for all using (crm.customer_visible(customer_id) and crm.has_perm('customers.edit'))
  with check (crm.customer_visible(customer_id) and crm.has_perm('customers.edit'));

alter table crm.customer_category_relationships enable row level security;
create policy sel on crm.customer_category_relationships for select using (crm.customer_visible(customer_id));
create policy wr on crm.customer_category_relationships for all using (crm.has_perm('records.reassign')) with check (crm.has_perm('records.reassign'));

alter table crm.leads enable row level security;
create policy sel on crm.leads for select using (crm.can_see_user(owner_id) or crm.has_perm('leads.view_all'));
create policy ins on crm.leads for insert with check (crm.has_perm('leads.create'));
create policy upd on crm.leads for update using ((crm.can_see_user(owner_id) and crm.has_perm('leads.edit')) or crm.has_perm('leads.distribute'));
create policy del on crm.leads for delete using (crm.has_perm('records.delete'));

alter table crm.campaigns enable row level security;
create policy sel on crm.campaigns for select using (true);
create policy wr on crm.campaigns for all using (crm.has_perm('campaigns.manage')) with check (crm.has_perm('campaigns.manage'));

alter table crm.opportunities enable row level security;
create policy sel on crm.opportunities for select using (crm.can_see_user(owner_id) or crm.opp_credited(id));
create policy ins on crm.opportunities for insert with check (crm.has_perm('opportunities.manage') and crm.customer_visible(customer_id));
create policy upd on crm.opportunities for update using (crm.has_perm('opportunities.manage') and (crm.can_see_user(owner_id) or crm.opp_credited(id)));
create policy del on crm.opportunities for delete using (crm.has_perm('records.delete'));

alter table crm.opportunity_credits enable row level security;
create policy sel on crm.opportunity_credits for select using (crm.opp_visible(opportunity_id));
create policy wr on crm.opportunity_credits for all using (crm.opp_visible(opportunity_id)) with check (crm.opp_visible(opportunity_id));

alter table crm.opportunity_competitors enable row level security;
create policy sel on crm.opportunity_competitors for select using (crm.opp_visible(opportunity_id));
create policy wr on crm.opportunity_competitors for all using (crm.opp_visible(opportunity_id)) with check (crm.opp_visible(opportunity_id));

alter table crm.samples enable row level security;
create policy sel on crm.samples for select using (crm.can_see_user(owner_id) or (opportunity_id is not null and crm.opp_credited(opportunity_id)));
create policy ins on crm.samples for insert with check (crm.has_perm('opportunities.manage') and crm.customer_visible(customer_id));
create policy upd on crm.samples for update using (crm.can_see_user(owner_id) or (opportunity_id is not null and crm.opp_credited(opportunity_id)));
create policy del on crm.samples for delete using (crm.has_perm('records.delete'));

alter table crm.quotations enable row level security;
create policy sel on crm.quotations for select using (crm.can_see_user(owner_id) or (opportunity_id is not null and crm.opp_credited(opportunity_id)));
create policy ins on crm.quotations for insert with check (crm.has_perm('quotations.manage') and crm.customer_visible(customer_id));
create policy upd on crm.quotations for update using ((crm.has_perm('quotations.manage') and crm.can_see_user(owner_id)) or crm.has_perm('quotations.approve'));
create policy del on crm.quotations for delete using (crm.has_perm('records.delete'));

alter table crm.quotation_items enable row level security;
create policy sel on crm.quotation_items for select using (exists (select 1 from crm.quotations q where q.id = quotation_id));
create policy wr on crm.quotation_items for all using (exists (select 1 from crm.quotations q where q.id = quotation_id))
  with check (exists (select 1 from crm.quotations q where q.id = quotation_id));

alter table crm.sales_orders enable row level security;
create policy sel on crm.sales_orders for select using (crm.can_see_user(owner_id) or crm.order_credited(id));
create policy ins on crm.sales_orders for insert with check (crm.has_perm('orders.manage') and crm.customer_visible(customer_id));
create policy upd on crm.sales_orders for update using (crm.has_perm('orders.manage') and crm.can_see_user(owner_id));
create policy del on crm.sales_orders for delete using (crm.has_perm('records.delete'));

alter table crm.sales_order_items enable row level security;
create policy sel on crm.sales_order_items for select using (exists (select 1 from crm.sales_orders o where o.id = order_id));
create policy wr on crm.sales_order_items for all using (exists (select 1 from crm.sales_orders o where o.id = order_id))
  with check (exists (select 1 from crm.sales_orders o where o.id = order_id));

alter table crm.order_credits enable row level security;
create policy sel on crm.order_credits for select using (exists (select 1 from crm.sales_orders o where o.id = order_id));
create policy wr on crm.order_credits for all using (crm.has_perm('records.reassign')) with check (crm.has_perm('records.reassign'));

alter table crm.activities enable row level security;
create policy sel on crm.activities for select using (crm.can_see_user(owner_id) or (opportunity_id is not null and crm.opp_credited(opportunity_id)));
create policy ins on crm.activities for insert with check (crm.can_see_user(owner_id));
create policy upd on crm.activities for update using (crm.can_see_user(owner_id));
create policy del on crm.activities for delete using (owner_id = crm.uid() or crm.has_perm('records.delete'));

alter table crm.sales_targets enable row level security;
create policy sel on crm.sales_targets for select using (crm.can_see_user(user_id));
create policy wr on crm.sales_targets for all using (crm.has_perm('targets.manage')) with check (crm.has_perm('targets.manage'));

alter table crm.target_revisions enable row level security;
create policy sel on crm.target_revisions for select using (crm.can_see_user(user_id));

alter table crm.notifications enable row level security;
create policy own on crm.notifications for all using (user_id = crm.uid()) with check (user_id = crm.uid());

alter table crm.attachments enable row level security;
create policy sel on crm.attachments for select using (true);
create policy wr on crm.attachments for insert with check (uploaded_by = crm.uid());

alter table crm.audit_log enable row level security;
create policy sel on crm.audit_log for select using (crm.has_perm('audit.view'));

alter table crm.integration_outbox enable row level security;
create policy sel on crm.integration_outbox for select using (crm.has_perm('admin.settings'));

-- ---------------------------------------------------------------------
-- Analytic views (security_invoker => RLS applies to the viewer)
-- ---------------------------------------------------------------------
create view crm.v_revenue with (security_invoker = true) as
select o.id as order_id, o.code as order_code, o.order_date, o.customer_id, o.category_id, pc.company_id,
       c.user_id, c.share_pct, o.owner_id,
       round(o.total_inr * c.share_pct / 100, 2) as revenue_inr,
       (cu.country <> coalesce(crm.setting('home_country') #>> '{}', 'India')) as is_export,
       cu.country, cu.customer_type, cu.industry, o.status
  from crm.sales_orders o
  join crm.order_credits c on c.order_id = o.id
  join crm.customers cu on cu.id = o.customer_id
  join crm.product_categories pc on pc.id = o.category_id
 where o.status <> 'Cancelled';

create view crm.v_pipeline with (security_invoker = true) as
select p.id as opportunity_id, p.code, p.title, p.customer_id, p.category_id, pc.company_id, c.user_id, c.share_pct, p.owner_id,
       s.name as stage, s.seq as stage_seq, s.is_won, s.is_lost, not (s.is_won or s.is_lost) as is_open,
       p.probability, p.expected_close, p.created_at, p.closed_at, p.stage_changed_at, p.last_activity_at, s.stall_days,
       round(p.value * crm.fx(p.currency, current_date) * c.share_pct / 100, 2) as value_inr,
       round(p.value * crm.fx(p.currency, current_date) * c.share_pct / 100 * p.probability / 100, 2) as weighted_inr,
       p.loss_reason
  from crm.opportunities p
  join crm.opportunity_credits c on c.opportunity_id = p.id
  join crm.opportunity_stages s on s.id = p.stage_id
  join crm.product_categories pc on pc.id = p.category_id;

-- Target matrix with derived quarter and FY (never stored => cannot drift from months)
create view crm.v_targets with (security_invoker = true) as
select t.user_id, t.category_id, t.month_start, t.amount_inr,
       crm.fy_start(t.month_start) as fy_start,
       ((extract(month from age(t.month_start, crm.fy_start(t.month_start)))::int) / 3) + 1 as fy_quarter
  from crm.sales_targets t;

-- Single KPI function shared by MD, Manager, Executive and category dashboards (rule 9)
create or replace function crm.kpis(p_from date, p_to date, p_categories uuid[] default null, p_user uuid default null)
returns jsonb language sql stable security invoker set search_path = crm, public, extensions as $$
  with rev as (
    select * from crm.v_revenue
     where order_date between p_from and p_to
       and (p_categories is null or category_id = any(p_categories))
       and (p_user is null or user_id = p_user)
  ), pipe as (
    select * from crm.v_pipeline
     where (p_categories is null or category_id = any(p_categories))
       and (p_user is null or user_id = p_user)
  ), ld as (
    select * from crm.leads
     where (p_categories is null or category_id = any(p_categories))
       and (p_user is null or owner_id = p_user)
  ), tg as (
    select coalesce(sum(amount_inr), 0) as amt from crm.sales_targets
     where month_start between date_trunc('month', p_from)::date and p_to
       and (p_categories is null or category_id = any(p_categories))
       and (p_user is null or user_id = p_user)
  ), closed as (
    select count(distinct opportunity_id) filter (where is_won and closed_at::date between p_from and p_to) as won,
           count(distinct opportunity_id) filter (where is_lost and closed_at::date between p_from and p_to) as lost
      from pipe
  ), q as (
    select count(*) filter (where status not in ('Draft','Internal Review','Approval Pending','Approved','Superseded')) as submitted
      from crm.quotations
     where quote_date between p_from and p_to and is_latest
       and (p_categories is null or category_id = any(p_categories))
       and (p_user is null or owner_id = p_user)
  ), fu as (
    select count(*) as overdue from crm.activities
     where completed_at is null and due_at < now()
       and (p_user is null or owner_id = p_user)
  ), nc as (
    select count(*) as n from crm.customer_category_relationships r
     where r.first_order_at between p_from and p_to
       and (p_categories is null or r.category_id = any(p_categories))
       and (p_user is null or exists (select 1 from rev where rev.customer_id = r.customer_id))
       and not exists (select 1 from crm.customer_category_relationships r2 where r2.customer_id = r.customer_id and r2.first_order_at < p_from)
  )
  select jsonb_build_object(
    'revenue',          (select coalesce(sum(revenue_inr), 0) from rev),
    'export_revenue',   (select coalesce(sum(revenue_inr), 0) from rev where is_export),
    'domestic_revenue', (select coalesce(sum(revenue_inr), 0) from rev where not is_export),
    'orders',           (select count(distinct order_id) from rev),
    'target',           (select amt from tg),
    'pipeline',         (select coalesce(sum(value_inr), 0) from pipe where is_open),
    'weighted_pipeline',(select coalesce(sum(weighted_inr), 0) from pipe where is_open),
    'open_opps',        (select count(distinct opportunity_id) from pipe where is_open),
    'won',              (select won from closed),
    'lost',             (select lost from closed),
    'total_leads',      (select count(*) from ld),
    'new_leads',        (select count(*) from ld where created_at::date between p_from and p_to),
    'qualified_leads',  (select count(*) from ld where status in ('Qualified','Converted') and created_at::date between p_from and p_to),
    'converted_leads',  (select count(*) from ld where status = 'Converted' and created_at::date between p_from and p_to),
    'quotations_submitted', (select submitted from q),
    'overdue_followups',(select overdue from fu),
    'new_customers',    (select n from nc)
  )
$$;
grant execute on function crm.kpis(date, date, uuid[], uuid) to crm_app;
grant select on crm.v_revenue, crm.v_pipeline, crm.v_targets to crm_app;
