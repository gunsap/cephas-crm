-- =====================================================================
-- Faster row-level security, same rules as 003/005.
-- Policies (altered in place) used to call per-row helper functions (each running its own
-- queries). Here the per-user facts are computed once per query, as
-- (select ...) init-plans: whether the user sees everything, which users'
-- records they see, and which deals/orders/customers are shared with them.
-- =====================================================================
set search_path = crm, public, extensions;

create or replace function crm.see_all() returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select crm.is_seeding() or crm.has_perm('records.view_all')
$$;
-- the current user plus, for managers, their direct reports
create or replace function crm.my_users() returns uuid[] language sql stable security definer set search_path = crm, public, extensions as $$
  select array(select crm.uid() union
               select t.id from crm.users t where t.manager_id = crm.uid() and crm.has_perm('records.view_team'))
$$;
create or replace function crm.my_opps() returns uuid[] language sql stable security definer set search_path = crm, public, extensions as $$
  select array(select opportunity_id from crm.opportunity_credits where user_id = crm.uid())
$$;
create or replace function crm.my_orders() returns uuid[] language sql stable security definer set search_path = crm, public, extensions as $$
  select array(select order_id from crm.order_credits where user_id = crm.uid())
$$;
-- deals visible to the user (owned by a visible user, or credited to them)
create or replace function crm.my_visible_opps() returns uuid[] language sql stable security definer set search_path = crm, public, extensions as $$
  select array(select id from crm.opportunities where owner_id = any(crm.my_users()) union select unnest(crm.my_opps()))
$$;
-- same rule as crm.customer_visible(), for all customers at once
create or replace function crm.my_customers() returns uuid[] language sql stable security definer set search_path = crm, public, extensions as $$
  select array(
    select id from crm.customers where owner_id = any(crm.my_users())
    union select customer_id from crm.customer_category_relationships where owner_id = crm.uid()
    union select customer_id from crm.opportunities where owner_id = crm.uid() or id = any(crm.my_opps())
    union select customer_id from crm.leads where owner_id = crm.uid() and customer_id is not null
    union select customer_id from crm.sales_orders where owner_id = crm.uid() or id = any(crm.my_orders()))
$$;
grant execute on function crm.see_all(), crm.my_users(), crm.my_opps(), crm.my_orders(), crm.my_visible_opps(), crm.my_customers() to crm_app;

-- Masters and users: has_perm once per query
do $$
declare t text;
begin
  foreach t in array array['companies','business_units','roles','permissions','role_permissions','product_categories','product_families',
                           'attribute_definitions','products','product_variants','lead_sources','opportunity_stages','competitors',
                           'currencies','exchange_rates','app_settings'] loop
    execute format('alter policy admin_write on crm.%I using ((select crm.has_perm(''admin.masters''))) with check ((select crm.has_perm(''admin.masters'')))', t);
  end loop;
end $$;
alter policy sales_add on crm.competitors with check ((select crm.has_perm('opportunities.manage')));
alter policy admin_write on crm.users using ((select crm.has_perm('admin.users'))) with check ((select crm.has_perm('admin.users')));

-- Customers
alter policy sel on crm.customers using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_customers())::uuid[]));
alter policy ins on crm.customers with check ((select crm.has_perm('customers.create')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[])));
alter policy upd on crm.customers using ((select crm.has_perm('customers.edit')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_customers())::uuid[])));
alter policy del on crm.customers using ((select crm.has_perm('records.delete')));

alter policy sel on crm.customer_contacts using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));
alter policy wr on crm.customer_contacts using ((select crm.has_perm('customers.edit')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])))
  with check ((select crm.has_perm('customers.edit')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));

alter policy sel on crm.customer_category_relationships using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));
alter policy wr on crm.customer_category_relationships using ((select crm.has_perm('records.reassign'))) with check ((select crm.has_perm('records.reassign')));

alter policy sel on crm.customer_feedback using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));
alter policy wr on crm.customer_feedback using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]))
  with check ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));

-- Leads
alter policy sel on crm.leads using ((select crm.see_all()) or (select crm.has_perm('leads.view_all')) or owner_id = any((select crm.my_users())::uuid[]));
alter policy ins on crm.leads with check ((select crm.has_perm('leads.create')));
alter policy upd on crm.leads using (((select crm.has_perm('leads.edit')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]))) or (select crm.has_perm('leads.distribute')));
alter policy del on crm.leads using ((select crm.has_perm('records.delete')));

alter policy wr on crm.campaigns using ((select crm.has_perm('campaigns.manage'))) with check ((select crm.has_perm('campaigns.manage')));

-- Opportunities
alter policy sel on crm.opportunities using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_opps())::uuid[]));
alter policy ins on crm.opportunities with check ((select crm.has_perm('opportunities.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
alter policy upd on crm.opportunities using ((select crm.has_perm('opportunities.manage')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_opps())::uuid[])));
alter policy del on crm.opportunities using ((select crm.has_perm('records.delete')));

alter policy sel on crm.opportunity_credits using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));
alter policy wr on crm.opportunity_credits using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]))
  with check ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));

alter policy sel on crm.opportunity_competitors using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));
alter policy wr on crm.opportunity_competitors using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]))
  with check ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));

-- Samples, quotations
alter policy sel on crm.samples using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
alter policy ins on crm.samples with check ((select crm.has_perm('opportunities.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
alter policy upd on crm.samples using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
alter policy del on crm.samples using ((select crm.has_perm('records.delete')));

alter policy sel on crm.quotations using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
alter policy ins on crm.quotations with check ((select crm.has_perm('quotations.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
alter policy upd on crm.quotations using (((select crm.has_perm('quotations.manage')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]))) or (select crm.has_perm('quotations.approve')));
alter policy del on crm.quotations using ((select crm.has_perm('records.delete')));

-- Orders
alter policy sel on crm.sales_orders using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_orders())::uuid[]));
alter policy ins on crm.sales_orders with check ((select crm.has_perm('orders.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
alter policy upd on crm.sales_orders using ((select crm.has_perm('orders.manage')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[])));
alter policy del on crm.sales_orders using ((select crm.has_perm('records.delete')));

alter policy wr on crm.order_credits using ((select crm.has_perm('records.reassign'))) with check ((select crm.has_perm('records.reassign')));

-- Activities, targets, notifications, files, audit
alter policy sel on crm.activities using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
alter policy ins on crm.activities with check ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]));
alter policy upd on crm.activities using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]));
alter policy del on crm.activities using (owner_id = (select crm.uid()) or (select crm.has_perm('records.delete')));

alter policy sel on crm.sales_targets using ((select crm.see_all()) or user_id = any((select crm.my_users())::uuid[]));
alter policy wr on crm.sales_targets using ((select crm.has_perm('targets.manage'))) with check ((select crm.has_perm('targets.manage')));
alter policy sel on crm.target_revisions using ((select crm.see_all()) or user_id = any((select crm.my_users())::uuid[]));

alter policy own on crm.notifications using (user_id = (select crm.uid())) with check (user_id = (select crm.uid()));
alter policy wr on crm.attachments with check (uploaded_by = (select crm.uid()));
alter policy del on crm.attachments using (uploaded_by = (select crm.uid()) or (select crm.has_perm('records.delete')));
alter policy sel on crm.audit_log using ((select crm.has_perm('audit.view')));
alter policy sel on crm.integration_outbox using ((select crm.has_perm('admin.settings')));

-- Views: read the home-country setting once per query, not once per row
create or replace view crm.v_revenue with (security_invoker = true) as
select o.id as order_id, o.code as order_code, o.order_date, o.customer_id, o.category_id, pc.company_id,
       c.user_id, c.share_pct, o.owner_id,
       round(o.total_inr * c.share_pct / 100, 2) as revenue_inr,
       (cu.country <> coalesce((select crm.setting('home_country') #>> '{}'), 'India')) as is_export,
       cu.country, cu.customer_type, cu.industry, o.status
  from crm.sales_orders o
  join crm.order_credits c on c.order_id = o.id
  join crm.customers cu on cu.id = o.customer_id
  join crm.product_categories pc on pc.id = o.category_id
 where o.status <> 'Cancelled';
