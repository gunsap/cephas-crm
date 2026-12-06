-- =====================================================================
-- Faster row-level security, same rules as 003/005.
-- Policies used to call per-row helper functions (each running its own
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
    execute format('drop policy admin_write on crm.%I', t);
    execute format('create policy admin_write on crm.%I for all using ((select crm.has_perm(''admin.masters''))) with check ((select crm.has_perm(''admin.masters'')))', t);
  end loop;
end $$;
drop policy sales_add on crm.competitors;
create policy sales_add on crm.competitors for insert with check ((select crm.has_perm('opportunities.manage')));
drop policy admin_write on crm.users;
create policy admin_write on crm.users for all using ((select crm.has_perm('admin.users'))) with check ((select crm.has_perm('admin.users')));

-- Customers
drop policy sel on crm.customers; drop policy ins on crm.customers; drop policy upd on crm.customers; drop policy del on crm.customers;
create policy sel on crm.customers for select using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_customers())::uuid[]));
create policy ins on crm.customers for insert with check ((select crm.has_perm('customers.create')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[])));
create policy upd on crm.customers for update using ((select crm.has_perm('customers.edit')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_customers())::uuid[])));
create policy del on crm.customers for delete using ((select crm.has_perm('records.delete')));

drop policy sel on crm.customer_contacts; drop policy wr on crm.customer_contacts;
create policy sel on crm.customer_contacts for select using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));
create policy wr on crm.customer_contacts for all
  using ((select crm.has_perm('customers.edit')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])))
  with check ((select crm.has_perm('customers.edit')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));

drop policy sel on crm.customer_category_relationships; drop policy wr on crm.customer_category_relationships;
create policy sel on crm.customer_category_relationships for select using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));
create policy wr on crm.customer_category_relationships for all using ((select crm.has_perm('records.reassign'))) with check ((select crm.has_perm('records.reassign')));

drop policy sel on crm.customer_feedback; drop policy wr on crm.customer_feedback;
create policy sel on crm.customer_feedback for select using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));
create policy wr on crm.customer_feedback for all using ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]))
  with check ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[]));

-- Leads
drop policy sel on crm.leads; drop policy ins on crm.leads; drop policy upd on crm.leads; drop policy del on crm.leads;
create policy sel on crm.leads for select using ((select crm.see_all()) or (select crm.has_perm('leads.view_all')) or owner_id = any((select crm.my_users())::uuid[]));
create policy ins on crm.leads for insert with check ((select crm.has_perm('leads.create')));
create policy upd on crm.leads for update using (((select crm.has_perm('leads.edit')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]))) or (select crm.has_perm('leads.distribute')));
create policy del on crm.leads for delete using ((select crm.has_perm('records.delete')));

drop policy wr on crm.campaigns;
create policy wr on crm.campaigns for all using ((select crm.has_perm('campaigns.manage'))) with check ((select crm.has_perm('campaigns.manage')));

-- Opportunities
drop policy sel on crm.opportunities; drop policy ins on crm.opportunities; drop policy upd on crm.opportunities; drop policy del on crm.opportunities;
create policy sel on crm.opportunities for select using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_opps())::uuid[]));
create policy ins on crm.opportunities for insert with check ((select crm.has_perm('opportunities.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
create policy upd on crm.opportunities for update using ((select crm.has_perm('opportunities.manage')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_opps())::uuid[])));
create policy del on crm.opportunities for delete using ((select crm.has_perm('records.delete')));

drop policy sel on crm.opportunity_credits; drop policy wr on crm.opportunity_credits;
create policy sel on crm.opportunity_credits for select using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));
create policy wr on crm.opportunity_credits for all using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]))
  with check ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));

drop policy sel on crm.opportunity_competitors; drop policy wr on crm.opportunity_competitors;
create policy sel on crm.opportunity_competitors for select using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));
create policy wr on crm.opportunity_competitors for all using ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]))
  with check ((select crm.see_all()) or opportunity_id = any((select crm.my_visible_opps())::uuid[]));

-- Samples, quotations
drop policy sel on crm.samples; drop policy ins on crm.samples; drop policy upd on crm.samples; drop policy del on crm.samples;
create policy sel on crm.samples for select using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
create policy ins on crm.samples for insert with check ((select crm.has_perm('opportunities.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
create policy upd on crm.samples for update using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
create policy del on crm.samples for delete using ((select crm.has_perm('records.delete')));

drop policy sel on crm.quotations; drop policy ins on crm.quotations; drop policy upd on crm.quotations; drop policy del on crm.quotations;
create policy sel on crm.quotations for select using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
create policy ins on crm.quotations for insert with check ((select crm.has_perm('quotations.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
create policy upd on crm.quotations for update using (((select crm.has_perm('quotations.manage')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]))) or (select crm.has_perm('quotations.approve')));
create policy del on crm.quotations for delete using ((select crm.has_perm('records.delete')));

-- Orders
drop policy sel on crm.sales_orders; drop policy ins on crm.sales_orders; drop policy upd on crm.sales_orders; drop policy del on crm.sales_orders;
create policy sel on crm.sales_orders for select using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or id = any((select crm.my_orders())::uuid[]));
create policy ins on crm.sales_orders for insert with check ((select crm.has_perm('orders.manage')) and ((select crm.see_all()) or customer_id = any((select crm.my_customers())::uuid[])));
create policy upd on crm.sales_orders for update using ((select crm.has_perm('orders.manage')) and ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[])));
create policy del on crm.sales_orders for delete using ((select crm.has_perm('records.delete')));

drop policy wr on crm.order_credits;
create policy wr on crm.order_credits for all using ((select crm.has_perm('records.reassign'))) with check ((select crm.has_perm('records.reassign')));

-- Activities, targets, notifications, files, audit
drop policy sel on crm.activities; drop policy ins on crm.activities; drop policy upd on crm.activities; drop policy del on crm.activities;
create policy sel on crm.activities for select using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]) or opportunity_id = any((select crm.my_opps())::uuid[]));
create policy ins on crm.activities for insert with check ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]));
create policy upd on crm.activities for update using ((select crm.see_all()) or owner_id = any((select crm.my_users())::uuid[]));
create policy del on crm.activities for delete using (owner_id = (select crm.uid()) or (select crm.has_perm('records.delete')));

drop policy sel on crm.sales_targets; drop policy wr on crm.sales_targets;
create policy sel on crm.sales_targets for select using ((select crm.see_all()) or user_id = any((select crm.my_users())::uuid[]));
create policy wr on crm.sales_targets for all using ((select crm.has_perm('targets.manage'))) with check ((select crm.has_perm('targets.manage')));
drop policy sel on crm.target_revisions;
create policy sel on crm.target_revisions for select using ((select crm.see_all()) or user_id = any((select crm.my_users())::uuid[]));

drop policy own on crm.notifications;
create policy own on crm.notifications for all using (user_id = (select crm.uid())) with check (user_id = (select crm.uid()));
drop policy wr on crm.attachments;
create policy wr on crm.attachments for insert with check (uploaded_by = (select crm.uid()));
drop policy del on crm.attachments;
create policy del on crm.attachments for delete using (uploaded_by = (select crm.uid()) or (select crm.has_perm('records.delete')));
drop policy sel on crm.audit_log;
create policy sel on crm.audit_log for select using ((select crm.has_perm('audit.view')));
drop policy sel on crm.integration_outbox;
create policy sel on crm.integration_outbox for select using ((select crm.has_perm('admin.settings')));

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
