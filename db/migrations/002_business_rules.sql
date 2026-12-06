-- =====================================================================
-- Business rules: session identity, permissions, validation, workflow
-- triggers, sales-credit integrity, target governance, audit trail.
-- On Supabase, crm.uid() maps to auth.uid(); everything else is identical.
-- =====================================================================
set search_path = crm, public, extensions;

-- ---------------------------------------------------------------------
-- Session identity helpers
-- ---------------------------------------------------------------------
create or replace function crm.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function crm.is_seeding() returns boolean language sql stable as $$
  select coalesce(current_setting('app.seeding', true), '') = 'on'
$$;

create or replace function crm.my_role() returns text language sql stable security definer set search_path = crm, public, extensions as $$
  select role_code from crm.users where id = crm.uid() and is_active
$$;

create or replace function crm.has_perm(p text) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select crm.is_seeding() or exists (
    select 1 from crm.users u join crm.role_permissions rp on rp.role_code = u.role_code
    where u.id = crm.uid() and u.is_active and rp.permission_code = p)
$$;

create or replace function crm.require_perm(p text) returns void language plpgsql stable as $$
begin
  if not crm.has_perm(p) then
    raise exception 'Permission denied: % is required for this action', p using errcode = '42501';
  end if;
end $$;

-- Users whose records the current user may see (record-level visibility)
create or replace function crm.can_see_user(owner uuid) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select crm.is_seeding()
      or owner = crm.uid()
      or crm.has_perm('records.view_all')
      or (crm.has_perm('records.view_team') and exists (select 1 from crm.users t where t.id = owner and t.manager_id = crm.uid()))
$$;

create or replace function crm.is_selling_user(u uuid) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select exists (select 1 from crm.users where id = u and is_active and role_code in ('sales_exec','sales_manager'))
$$;

create or replace function crm.opp_credited(o uuid) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select exists (select 1 from crm.opportunity_credits c where c.opportunity_id = o and c.user_id = crm.uid())
$$;

create or replace function crm.order_credited(o uuid) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select exists (select 1 from crm.order_credits c where c.order_id = o and c.user_id = crm.uid())
$$;

create or replace function crm.opp_visible(o uuid) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select exists (select 1 from crm.opportunities x where x.id = o and (crm.can_see_user(x.owner_id) or crm.opp_credited(x.id)))
$$;

-- A customer is visible to its owner, to anyone who owns/shares a deal, lead or order with it,
-- and to managers / MD. One unified master, filtered per user.
create or replace function crm.customer_visible(c uuid) returns boolean language sql stable security definer set search_path = crm, public, extensions as $$
  select exists (select 1 from crm.customers x where x.id = c and crm.can_see_user(x.owner_id))
      or exists (select 1 from crm.customer_category_relationships r where r.customer_id = c and r.owner_id = crm.uid())
      or exists (select 1 from crm.opportunities o where o.customer_id = c and (o.owner_id = crm.uid() or crm.opp_credited(o.id)))
      or exists (select 1 from crm.leads l where l.customer_id = c and l.owner_id = crm.uid())
      or exists (select 1 from crm.sales_orders s where s.customer_id = c and (s.owner_id = crm.uid() or crm.order_credited(s.id)))
$$;

create or replace function crm.setting(k text) returns jsonb language sql stable security definer set search_path = crm, public, extensions as $$
  select value from crm.app_settings where key = k
$$;

-- Indian financial year (start month configurable, default April)
create or replace function crm.fy_start(d date) returns date language sql stable as $$
  select case when extract(month from d) >= coalesce((crm.setting('fy_start_month'))::int, 4)
              then make_date(extract(year from d)::int, coalesce((crm.setting('fy_start_month'))::int, 4), 1)
              else make_date(extract(year from d)::int - 1, coalesce((crm.setting('fy_start_month'))::int, 4), 1) end
$$;

create or replace function crm.fy_label(d date) returns text language sql stable as $$
  select 'FY ' || to_char(crm.fy_start(d), 'YYYY') || '-' || to_char(crm.fy_start(d) + interval '1 year', 'YY')
$$;

create or replace function crm.fx(cur char(3), on_date date) returns numeric language sql stable security definer set search_path = crm, public, extensions as $$
  select case when cur = 'INR' then 1 else coalesce(
    (select rate_to_inr from crm.exchange_rates where currency = cur and effective_from <= on_date order by effective_from desc limit 1),
    (select rate_to_inr from crm.exchange_rates where currency = cur order by effective_from limit 1)) end
$$;

create or replace function crm.notify(p_user uuid, p_kind text, p_title text, p_body text, p_entity text, p_entity_id uuid)
returns void language sql security definer set search_path = crm, public, extensions as $$
  insert into crm.notifications(user_id, kind, title, body, entity, entity_id)
  select p_user, p_kind, p_title, p_body, p_entity, p_entity_id
  where p_user is not null and not crm.is_seeding()
$$;

create or replace function crm.notify_managers(p_kind text, p_title text, p_body text, p_entity text, p_entity_id uuid)
returns void language sql security definer set search_path = crm, public, extensions as $$
  insert into crm.notifications(user_id, kind, title, body, entity, entity_id)
  select u.id, p_kind, p_title, p_body, p_entity, p_entity_id from crm.users u
  where u.is_active and u.role_code in ('sales_manager','md') and u.id is distinct from crm.uid() and not crm.is_seeding()
$$;

create or replace function crm.emit(p_event text, p_payload jsonb) returns void language sql security definer set search_path = crm, public, extensions as $$
  insert into crm.integration_outbox(event_type, payload, status)
  select p_event, p_payload, case when coalesce((crm.setting('webhooks_enabled'))::boolean, false) then 'pending' else 'disabled' end
  where not crm.is_seeding()
$$;

create or replace function crm.user_name(u uuid) returns text language sql stable security definer set search_path = crm, public, extensions as $$
  select full_name from crm.users where id = u
$$;

-- ---------------------------------------------------------------------
-- Generic triggers
-- ---------------------------------------------------------------------
create or replace function crm.tg_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function crm.tg_audit() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare diff jsonb := '{}'; k text; o jsonb; n jsonb;
begin
  if crm.is_seeding() then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old); n := to_jsonb(new);
    for k in select jsonb_object_keys(n) loop
      if k not in ('updated_at','last_activity_at','password_hash','last_login_at') and (o -> k) is distinct from (n -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
      end if;
    end loop;
    if diff = '{}' then return new; end if;
    insert into crm.audit_log(table_name, record_id, action, changed, user_id) values (tg_table_name, new.id, 'update', diff, crm.uid());
    return new;
  elsif tg_op = 'INSERT' then
    insert into crm.audit_log(table_name, record_id, action, changed, user_id) values (tg_table_name, new.id, 'insert', null, crm.uid());
    return new;
  else
    insert into crm.audit_log(table_name, record_id, action, changed, user_id) values (tg_table_name, old.id, 'delete', to_jsonb(old), crm.uid());
    return old;
  end if;
end $$;

-- Owner (primary executive) governance: valid seller; only authorised roles may reassign
create or replace function crm.tg_owner_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.owner_id is null then new.owner_id := crm.uid(); end if;
    if not crm.is_seeding() and new.owner_id <> crm.uid() and not crm.has_perm('records.reassign')
       and not (tg_table_name = 'leads' and crm.has_perm('leads.distribute')) then
      raise exception 'You can only create records assigned to yourself' using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id then
    if not crm.has_perm('records.reassign') then
      raise exception 'Only a Sales Manager, MD or administrator can reassign records' using errcode = '42501';
    end if;
  end if;
  if tg_table_name in ('leads','opportunities') and not crm.is_seeding() and not crm.is_selling_user(new.owner_id) then
    raise exception 'The primary executive must be an active sales executive or sales manager';
  end if;
  if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id then
    perform crm.notify(new.owner_id, 'assignment', initcap(rtrim(tg_table_name, 's')) || ' assigned to you',
      coalesce(to_jsonb(new) ->> 'code', '') || ' was reassigned to you by ' || coalesce(crm.user_name(crm.uid()), 'system'),
      rtrim(tg_table_name, 's'), new.id);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Customer master
-- ---------------------------------------------------------------------
create or replace function crm.tg_customer_dup() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare hit record;
begin
  select code, legal_name into hit from crm.customers
   where norm_name = regexp_replace(lower(new.legal_name), '(\m(pvt|private|ltd|limited|llc|inc|gmbh|co|corp|corporation|plc|the|and|sa|bv)\M)|[^a-z0-9]', '', 'g')
     and lower(country) = lower(new.country) and id <> new.id limit 1;
  if found then
    raise exception 'Duplicate customer: % (%) already exists in the customer master', hit.legal_name, hit.code using errcode = '23505';
  end if;
  if new.tax_id is not null and exists (select 1 from crm.customers where upper(tax_id) = upper(new.tax_id) and id <> new.id) then
    raise exception 'Duplicate customer: tax registration % is already on file', new.tax_id using errcode = '23505';
  end if;
  new.created_by := coalesce(new.created_by, crm.uid());
  return new;
end $$;

-- Maintain the per-category relationship under the unified customer profile
create or replace function crm.touch_relationship(c uuid, cat uuid, owner uuid, d date, is_order boolean)
returns void language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  if c is null or cat is null then return; end if;
  insert into crm.customer_category_relationships as r (customer_id, category_id, status, owner_id, first_enquiry_at, first_order_at, last_order_at)
  values (c, cat, case when is_order then 'Active' else 'Prospect' end, owner, d, case when is_order then d end, case when is_order then d end)
  on conflict (customer_id, category_id) do update set
    status = case when is_order then 'Active' else r.status end,
    owner_id = coalesce(r.owner_id, excluded.owner_id),
    first_enquiry_at = least(r.first_enquiry_at, excluded.first_enquiry_at),
    first_order_at = case when is_order then least(coalesce(r.first_order_at, d), d) else r.first_order_at end,
    last_order_at  = case when is_order then greatest(coalesce(r.last_order_at, d), d) else r.last_order_at end;
  if is_order then
    update crm.customers set status = 'Active' where id = c and status in ('Prospect','Dormant');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Leads: scoring, status workflow, conversion, distribution
-- ---------------------------------------------------------------------
create or replace function crm.lead_score_of(l crm.leads) returns int language plpgsql stable security definer set search_path = crm, public, extensions as $$
declare s int := 0; inr numeric; src text;
begin
  inr := coalesce(l.est_value, 0) * coalesce(crm.fx(l.currency, current_date), 1);
  s := s + case when inr >= 5000000 then 30 when inr >= 1500000 then 22 when inr >= 500000 then 15 when inr > 0 then 8 else 0 end;
  s := s + case l.priority when 'Hot' then 20 when 'High' then 14 when 'Medium' then 8 else 3 end;
  select name into src from crm.lead_sources where id = l.source_id;
  s := s + case when src in ('Existing Customers','Referrals','Distributors') then 15
                when src in ('Exhibitions and Trade Shows','International Trade Fairs','Product Enquiry Forms','Company Website') then 11
                when src in ('LinkedIn','Email Campaigns','Direct Marketing') then 7 else 5 end;
  s := s + case when l.customer_type in ('OEM Customer','Distributor','Importer','Contract Manufacturing Customer','Private Label Customer') then 10 else 5 end;
  s := s + (case when l.email is not null then 3 else 0 end) + (case when l.mobile is not null then 3 else 0 end)
         + (case when l.website is not null then 2 else 0 end) + (case when l.est_quantity is not null then 2 else 0 end);
  s := s + case l.status when 'Qualified' then 10 when 'Engaged' then 7 when 'Contacted' then 4 when 'Nurturing' then 2 else 0 end;
  if l.last_activity_at is not null and l.last_activity_at < now() - interval '30 days' then s := s - 8; end if;
  return greatest(0, least(100, s));
end $$;

create or replace function crm.tg_lead_rules() returns trigger language plpgsql as $$
declare allowed text[];
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, crm.uid());
    if new.status = 'New' and new.owner_id is not null and not crm.is_seeding() then new.status := 'Assigned'; end if;
  elsif new.status is distinct from old.status and not crm.is_seeding() then
    allowed := case old.status
      when 'New'        then array['Assigned','Contacted','Disqualified']
      when 'Assigned'   then array['Contacted','Engaged','Nurturing','Disqualified']
      when 'Contacted'  then array['Engaged','Qualified','Nurturing','Disqualified']
      when 'Engaged'    then array['Qualified','Nurturing','Disqualified','Converted']
      when 'Qualified'  then array['Nurturing','Disqualified','Converted','Engaged']
      when 'Nurturing'  then array['Contacted','Engaged','Qualified','Disqualified']
      when 'Disqualified' then array['Nurturing']
      else array[]::text[] end;
    if not (new.status = any(allowed)) then
      raise exception 'A lead cannot move from % to %', old.status, new.status;
    end if;
    if new.status = 'Converted' and coalesce(current_setting('app.converting', true), '') <> 'on' then
      raise exception 'Use "Convert lead" to convert a lead into an account, contact and opportunity';
    end if;
    if old.status = 'Disqualified' and not crm.has_perm('records.reassign') then
      raise exception 'Only a manager can reopen a disqualified lead' using errcode = '42501';
    end if;
    if new.status in ('Contacted','Engaged','Qualified') and new.first_contacted_at is null then new.first_contacted_at := now(); end if;
  end if;
  if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id and new.status = 'New' then new.status := 'Assigned'; end if;
  new.score := crm.lead_score_of(new);
  return new;
end $$;

create or replace function crm.tg_lead_after() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  if tg_op = 'INSERT' then
    if new.customer_id is not null then perform crm.touch_relationship(new.customer_id, new.category_id, new.owner_id, new.created_at::date, false); end if;
    if new.owner_id is distinct from crm.uid() then
      perform crm.notify(new.owner_id, 'assignment', 'New lead assigned: ' || new.company_name, new.code || ' · ' || coalesce(new.interested_products, ''), 'lead', new.id);
    end if;
    perform crm.emit('lead.created', jsonb_build_object('id', new.id, 'code', new.code, 'company', new.company_name));
  end if;
  return new;
end $$;

-- Duplicate detection across leads AND customers (minimal fields, ignores RLS on purpose
-- so an executive learns that a record exists and who owns it, without seeing its details)
create or replace function crm.find_duplicates(p_name text, p_email text default null, p_phone text default null, p_exclude uuid default null)
returns table(kind text, id uuid, code text, name text, country text, owner_name text, match_reason text, similarity real)
language sql stable security definer set search_path = crm, public, extensions as $$
  select 'customer', c.id, c.code, c.legal_name, c.country, u.full_name,
         case when c.norm_name = regexp_replace(lower(p_name), '(\m(pvt|private|ltd|limited|llc|inc|gmbh|co|corp|corporation|plc|the|and|sa|bv)\M)|[^a-z0-9]', '', 'g') then 'Same company name' else 'Similar company name' end,
         public.similarity(c.legal_name, p_name)
    from crm.customers c join crm.users u on u.id = c.owner_id
   where c.id is distinct from p_exclude and length(coalesce(p_name,'')) > 2 and public.similarity(c.legal_name, p_name) > 0.45
  union all
  select 'lead', l.id, l.code, l.company_name, l.country, u.full_name,
         case when p_email is not null and lower(l.email) = lower(p_email) then 'Same e-mail'
              when p_phone is not null and regexp_replace(l.mobile,'\D','','g') = regexp_replace(p_phone,'\D','','g') then 'Same mobile'
              else 'Similar company name' end,
         greatest(public.similarity(l.company_name, coalesce(p_name,'')),
                  case when p_email is not null and lower(l.email) = lower(p_email) then 1 else 0 end,
                  case when p_phone is not null and length(regexp_replace(p_phone,'\D','','g')) > 6 and regexp_replace(l.mobile,'\D','','g') = regexp_replace(p_phone,'\D','','g') then 1 else 0 end)::real
    from crm.leads l join crm.users u on u.id = l.owner_id
   where l.id is distinct from p_exclude and l.status not in ('Disqualified')
     and ((length(coalesce(p_name,'')) > 2 and public.similarity(l.company_name, p_name) > 0.45)
       or (p_email is not null and lower(l.email) = lower(p_email))
       or (p_phone is not null and length(regexp_replace(p_phone,'\D','','g')) > 6 and regexp_replace(l.mobile,'\D','','g') = regexp_replace(p_phone,'\D','','g')))
  order by 8 desc limit 8
$$;

-- Automatic distribution: round-robin across active executives (least recently assigned first)
-- or load-balanced (fewest open leads), selected by app setting 'lead_distribution'.
create or replace function crm.next_lead_owner() returns uuid language sql stable security definer set search_path = crm, public, extensions as $$
  select u.id from crm.users u
   where u.is_active and u.in_round_robin and u.role_code = 'sales_exec'
   order by case when coalesce(crm.setting('lead_distribution') #>> '{}', 'round_robin') = 'load_balanced'
                 then (select count(*) from crm.leads l where l.owner_id = u.id and l.status not in ('Converted','Disqualified'))
                 else 0 end,
            (select max(created_at) from crm.leads l where l.owner_id = u.id) nulls first, u.full_name
   limit 1
$$;

create or replace function crm.auto_assign_lead(p_lead uuid) returns uuid language plpgsql security definer set search_path = crm, public, extensions as $$
declare o uuid;
begin
  perform crm.require_perm('leads.distribute');
  o := crm.next_lead_owner();
  if o is null then raise exception 'No active sales executive is in the distribution pool'; end if;
  update crm.leads set owner_id = o where id = p_lead;
  return o;
end $$;

-- Lead conversion -> Account (existing or new), Contact and Opportunity, atomically
create or replace function crm.convert_lead(p_lead uuid, p_customer uuid default null, p_create_opportunity boolean default true,
                                            p_opp_title text default null, p_expected_close date default null)
returns jsonb language plpgsql set search_path = crm, public, extensions as $$
declare l crm.leads; c uuid := p_customer; ct uuid; o uuid; st uuid; unit numeric;
begin
  select * into l from crm.leads where id = p_lead;
  if not found then raise exception 'Lead not found or not visible to you'; end if;
  if l.status = 'Converted' then raise exception 'Lead % is already converted', l.code; end if;
  if l.status not in ('Engaged','Qualified') then raise exception 'Only Engaged or Qualified leads can be converted (this one is %)', l.status; end if;

  if c is null then
    insert into crm.customers(legal_name, customer_type, industry, country, state, city, website, currency, owner_id, is_sample)
    values (l.company_name, coalesce(l.customer_type, 'Industrial Customer'), l.industry, l.country, l.state, l.city, l.website, l.currency, l.owner_id, l.is_sample)
    returning id into c;
  end if;
  insert into crm.customer_contacts(customer_id, full_name, designation, email, phone, is_primary)
  values (c, l.contact_person, l.designation, l.email, l.mobile, not exists (select 1 from crm.customer_contacts where customer_id = c and is_primary))
  returning id into ct;

  if p_create_opportunity then
    select id into st from crm.opportunity_stages where (category_id = l.category_id or category_id is null) and not is_won and not is_lost
     order by (category_id is null), seq limit 1;
    unit := case when coalesce(l.est_quantity, 0) > 0 then round(coalesce(l.est_value, 0) / l.est_quantity, 4) else coalesce(l.est_value, 0) end;
    insert into crm.opportunities(title, customer_id, contact_id, category_id, product_id, requirement, quantity, unit_price, currency,
                                  expected_close, stage_id, owner_id, lead_id, campaign_id, is_sample)
    values (coalesce(p_opp_title, l.company_name || ' — ' || coalesce(l.interested_products, 'Enquiry')), c, ct, l.category_id, l.product_id,
            l.description, case when coalesce(l.est_quantity,0) > 0 then l.est_quantity else 1 end, unit, l.currency,
            coalesce(p_expected_close, l.expected_close, current_date + 60), st, l.owner_id, l.id, l.campaign_id, l.is_sample)
    returning id into o;
  end if;

  perform set_config('app.converting', 'on', true);
  update crm.leads set status = 'Converted', customer_id = c, opportunity_id = o, converted_at = now() where id = p_lead;
  perform set_config('app.converting', '', true);
  perform crm.touch_relationship(c, l.category_id, l.owner_id, current_date, false);
  update crm.activities set customer_id = c, opportunity_id = coalesce(opportunity_id, o) where lead_id = p_lead;
  return jsonb_build_object('customer_id', c, 'contact_id', ct, 'opportunity_id', o);
end $$;

-- ---------------------------------------------------------------------
-- Opportunities: stage rules, credit split integrity
-- ---------------------------------------------------------------------
create or replace function crm.tg_opp_rules() returns trigger language plpgsql as $$
declare st crm.opportunity_stages;
begin
  select * into st from crm.opportunity_stages where id = new.stage_id;
  if (st.category_id is not null and st.category_id <> new.category_id)
     or (st.category_id is null and exists (select 1 from crm.opportunity_stages x where x.category_id = new.category_id)) then
    raise exception 'Stage "%" does not belong to this product category''s pipeline', st.name;
  end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, crm.uid()); end if;
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    new.probability := st.probability;
    if tg_op = 'UPDATE' and not crm.is_seeding() then new.stage_changed_at := now(); end if;
    if st.is_won or st.is_lost then new.closed_at := coalesce(new.closed_at, now()); else new.closed_at := null; end if;
  end if;
  if st.is_lost and coalesce(trim(new.loss_reason), '') = '' then
    raise exception 'A loss reason is required to mark an opportunity as Lost';
  end if;
  if st.is_won then new.probability := 100; elsif st.is_lost then new.probability := 0; end if;
  return new;
end $$;

create or replace function crm.tg_opp_after() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare st text; won boolean; v_inr numeric; threshold numeric;
begin
  if tg_op = 'INSERT' then
    insert into crm.opportunity_credits(opportunity_id, user_id, share_pct, role) values (new.id, new.owner_id, 100, 'Primary');
    perform crm.touch_relationship(new.customer_id, new.category_id, new.owner_id, new.created_at::date, false);
    return new;
  end if;
  -- primary executive changed: move the primary's credit (never creates a second 100%)
  if new.owner_id is distinct from old.owner_id then
    if exists (select 1 from crm.opportunity_credits where opportunity_id = new.id and user_id = new.owner_id) then
      update crm.opportunity_credits set share_pct = share_pct + coalesce((select share_pct from crm.opportunity_credits where opportunity_id = new.id and user_id = old.owner_id), 0),
             role = 'Primary' where opportunity_id = new.id and user_id = new.owner_id;
      delete from crm.opportunity_credits where opportunity_id = new.id and user_id = old.owner_id;
    else
      update crm.opportunity_credits set user_id = new.owner_id where opportunity_id = new.id and user_id = old.owner_id;
    end if;
  end if;
  if new.stage_id is distinct from old.stage_id then
    select name, is_won into st, won from crm.opportunity_stages where id = new.stage_id;
    v_inr := new.value * crm.fx(new.currency, current_date);
    threshold := coalesce((crm.setting('high_value_threshold_inr'))::numeric, 2500000);
    if new.owner_id is distinct from crm.uid() then
      perform crm.notify(new.owner_id, 'stage', new.code || ' moved to ' || st, new.title, 'opportunity', new.id);
    end if;
    if v_inr >= threshold then
      perform crm.notify_managers('high_value', 'High-value deal update: ' || new.code, new.title || ' → ' || st, 'opportunity', new.id);
    end if;
    if won then perform crm.emit('opportunity.won', jsonb_build_object('id', new.id, 'code', new.code, 'value', new.value, 'currency', new.currency)); end if;
  end if;
  return new;
end $$;

create or replace function crm.tg_opp_credit_check() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare o uuid := coalesce(new.opportunity_id, old.opportunity_id); total numeric; owner uuid;
begin
  select owner_id into owner from crm.opportunities where id = o;
  if not found then return null; end if;           -- parent deleted
  select coalesce(sum(share_pct), 0) into total from crm.opportunity_credits where opportunity_id = o;
  if total <> 100 then
    raise exception 'Sales credit split for this opportunity must total 100%% (currently %%%)', total;
  end if;
  if not exists (select 1 from crm.opportunity_credits where opportunity_id = o and user_id = owner) then
    raise exception 'The primary executive must hold a share of the sales credit';
  end if;
  return null;
end $$;

-- Replace the credit split atomically: [{user_id, share_pct, role}]
create or replace function crm.set_opportunity_credits(p_opp uuid, p_split jsonb) returns void language plpgsql set search_path = crm, public, extensions as $$
declare o crm.opportunities;
begin
  select * into o from crm.opportunities where id = p_opp;
  if not found then raise exception 'Opportunity not found or not visible to you'; end if;
  if o.owner_id <> crm.uid() and not crm.has_perm('records.reassign') then
    raise exception 'Only the primary executive or a manager can change the sales-credit split' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(p_split) e where not crm.is_selling_user((e->>'user_id')::uuid)) then
    raise exception 'Sales credit can only be given to active sales executives or managers';
  end if;
  delete from crm.opportunity_credits where opportunity_id = p_opp;
  insert into crm.opportunity_credits(opportunity_id, user_id, share_pct, role)
  select p_opp, (e->>'user_id')::uuid, (e->>'share_pct')::numeric,
         case when (e->>'user_id')::uuid = o.owner_id then 'Primary' else coalesce(e->>'role', 'Co-seller') end
    from jsonb_array_elements(p_split) e;
end $$;

-- ---------------------------------------------------------------------
-- Quotations: numbering, totals, approval authority, versioning
-- ---------------------------------------------------------------------
create sequence crm.seq_quote start 1;

create or replace function crm.tg_quote_rules() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare lim numeric; max_line numeric;
begin
  if tg_op = 'INSERT' and (new.number is null or new.number = '') then
    new.number := 'QT/' || to_char(crm.fy_start(new.quote_date), 'YY') || '-' || to_char(crm.fy_start(new.quote_date) + interval '1 year', 'YY')
                  || '/' || lpad(nextval('crm.seq_quote')::text, 4, '0');
  end if;
  -- approval authority: discount above the owner's limit needs approval by an authorised approver
  select approval_limit_pct into lim from crm.users where id = new.owner_id;
  select coalesce(max(discount_pct), 0) into max_line from crm.quotation_items where quotation_id = new.id;
  new.needs_approval := greatest(new.discount_pct, max_line) > coalesce(lim, 0)
                        or new.total * crm.fx(new.currency, new.quote_date) > coalesce((crm.setting('quote_approval_value_inr'))::numeric, 5000000);
  if tg_op = 'UPDATE' and new.status is distinct from old.status and not crm.is_seeding() then
    if old.status in ('Accepted','Rejected','Expired','Superseded') and new.status <> 'Superseded' then
      raise exception 'Quotation % v% is closed (%); create a revision instead', new.number, new.version, old.status;
    end if;
    if new.status = 'Approved' then
      perform crm.require_perm('quotations.approve');
      if new.owner_id = crm.uid() and new.needs_approval and crm.my_role() not in ('md','super_admin') then
        raise exception 'You cannot approve your own quotation above your authority limit';
      end if;
      new.approved_by := crm.uid(); new.approved_at := now();
    end if;
    if new.status = 'Sent' then
      if new.needs_approval and new.approved_at is null then
        raise exception 'This quotation exceeds the approval limit and must be approved before it is sent';
      end if;
      if not exists (select 1 from crm.quotation_items where quotation_id = new.id) then
        raise exception 'Add at least one line item before sending';
      end if;
      new.sent_at := now();
    end if;
    if new.status = 'Approval Pending' then
      perform crm.notify_managers('approval', 'Quotation approval pending: ' || new.number, 'Total ' || new.currency || ' ' || to_char(new.total, 'FM999,999,999,990.00'), 'quotation', new.id);
    end if;
  end if;
  -- editing commercial terms after approval resets the approval
  if tg_op = 'UPDATE' and old.approved_at is not null and new.status in ('Draft','Internal Review','Approval Pending')
     and (new.discount_pct <> old.discount_pct or new.total <> old.total) then
    new.approved_at := null; new.approved_by := null;
  end if;
  return new;
end $$;

create or replace function crm.recalc_quotation(q uuid) returns void language plpgsql security definer set search_path = crm, public, extensions as $$
declare sub numeric;
begin
  select coalesce(sum(amount), 0) into sub from crm.quotation_items where quotation_id = q;
  update crm.quotations set subtotal = sub,
         total = round((sub * (1 - discount_pct/100) + freight + packaging) * (1 + tax_pct/100), 2)
   where id = q;
end $$;

create or replace function crm.tg_quote_recalc_self() returns trigger language plpgsql as $$
begin
  new.total := round((new.subtotal * (1 - new.discount_pct/100) + new.freight + new.packaging) * (1 + new.tax_pct/100), 2);
  return new;
end $$;

create or replace function crm.tg_quote_item_after() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare st text;
begin
  select status into st from crm.quotations where id = coalesce(new.quotation_id, old.quotation_id);
  if st not in ('Draft','Internal Review','Approval Pending') and not crm.is_seeding() then
    raise exception 'Line items can only be changed while the quotation is in Draft, Internal Review or Approval Pending';
  end if;
  perform crm.recalc_quotation(coalesce(new.quotation_id, old.quotation_id));
  return null;
end $$;

create or replace function crm.revise_quotation(p_quote uuid) returns uuid language plpgsql set search_path = crm, public, extensions as $$
declare q crm.quotations; nid uuid;
begin
  select * into q from crm.quotations where id = p_quote;
  if not found then raise exception 'Quotation not found or not visible to you'; end if;
  if not q.is_latest then raise exception 'Only the latest version can be revised'; end if;
  update crm.quotations set is_latest = false, status = case when status in ('Accepted','Rejected','Expired') then status else 'Superseded' end where id = q.id;
  insert into crm.quotations(number, version, is_latest, customer_id, contact_id, opportunity_id, category_id, owner_id, currency, quote_date, valid_until,
     status, discount_pct, tax_pct, freight, packaging, payment_terms, delivery_terms, incoterms, lead_time, special_conditions, is_sample)
  values (q.number, q.version + 1, true, q.customer_id, q.contact_id, q.opportunity_id, q.category_id, q.owner_id, q.currency, current_date,
     greatest(q.valid_until, current_date + 30), 'Draft', q.discount_pct, q.tax_pct, q.freight, q.packaging, q.payment_terms, q.delivery_terms,
     q.incoterms, q.lead_time, q.special_conditions, q.is_sample)
  returning id into nid;
  insert into crm.quotation_items(quotation_id, line_no, product_id, description, specification, quantity, uom, unit_price, discount_pct)
  select nid, line_no, product_id, description, specification, quantity, uom, unit_price, discount_pct from crm.quotation_items where quotation_id = q.id;
  perform crm.recalc_quotation(nid);
  return nid;
end $$;

-- ---------------------------------------------------------------------
-- Sales orders: FX snapshot, credit copy (no double counting), relationship
-- ---------------------------------------------------------------------
create or replace function crm.tg_order_rules() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.fx_rate := coalesce(crm.fx(new.currency, new.order_date), 1);
  end if;
  return new;
end $$;

create or replace function crm.tg_order_after() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  if tg_op = 'INSERT' then
    if new.opportunity_id is not null and exists (select 1 from crm.opportunity_credits where opportunity_id = new.opportunity_id) then
      insert into crm.order_credits(order_id, user_id, share_pct)
      select new.id, user_id, share_pct from crm.opportunity_credits where opportunity_id = new.opportunity_id;
    else
      insert into crm.order_credits(order_id, user_id, share_pct) values (new.id, new.owner_id, 100);
    end if;
    perform crm.touch_relationship(new.customer_id, new.category_id, new.owner_id, new.order_date, true);
    perform crm.emit('order.created', jsonb_build_object('id', new.id, 'code', new.code, 'po', new.customer_po, 'total', new.total, 'currency', new.currency));
  elsif new.status is distinct from old.status then
    perform crm.emit('order.status_changed', jsonb_build_object('id', new.id, 'code', new.code, 'status', new.status));
  end if;
  return new;
end $$;

create or replace function crm.tg_order_credit_check() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare o uuid := coalesce(new.order_id, old.order_id); total numeric;
begin
  if not exists (select 1 from crm.sales_orders where id = o) then return null; end if;
  select coalesce(sum(share_pct), 0) into total from crm.order_credits where order_id = o;
  if total <> 100 then raise exception 'Revenue credit for an order must total 100%% (currently %%%)', total; end if;
  return null;
end $$;

create or replace function crm.recalc_order(o uuid) returns void language sql security definer set search_path = crm, public, extensions as $$
  update crm.sales_orders set total = coalesce((select sum(amount) from crm.sales_order_items where order_id = o), 0) where id = o
$$;
create or replace function crm.tg_order_item_after() returns trigger language plpgsql as $$
begin perform crm.recalc_order(coalesce(new.order_id, old.order_id)); return null; end $$;

-- ---------------------------------------------------------------------
-- Samples workflow
-- ---------------------------------------------------------------------
create or replace function crm.tg_sample_rules() returns trigger language plpgsql as $$
declare ord text[] := array['Requested','Internal Review','Preparation','Dispatched','Received','Evaluation Pending','Approved','Rejected'];
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and not crm.is_seeding() then
    if old.status in ('Approved','Rejected') then raise exception 'Sample % is already closed as %', new.code, old.status; end if;
    if array_position(ord, new.status) < array_position(ord, old.status) then
      raise exception 'A sample cannot move back from % to %', old.status, new.status;
    end if;
    if new.status = 'Dispatched' then new.dispatch_date := coalesce(new.dispatch_date, current_date); end if;
    if new.status = 'Received' then new.received_date := coalesce(new.received_date, current_date);
       new.expected_feedback_date := coalesce(new.expected_feedback_date, current_date + 14); end if;
    if new.status in ('Approved','Rejected') and coalesce(trim(new.evaluation_result), '') = '' then
      raise exception 'Record the evaluation result before closing the sample';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Activities keep leads and deals "warm"
-- ---------------------------------------------------------------------
create or replace function crm.tg_activity_after() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
declare t timestamptz := coalesce(new.completed_at, new.created_at);
begin
  if new.completed_at is not null then
    if new.lead_id is not null then
      update crm.leads set last_activity_at = greatest(coalesce(last_activity_at, t), t),
             first_contacted_at = coalesce(first_contacted_at, t) where id = new.lead_id;
      update crm.leads set status = 'Contacted' where id = new.lead_id and status in ('New','Assigned');
    end if;
    if new.opportunity_id is not null then
      update crm.opportunities set last_activity_at = greatest(coalesce(last_activity_at, t), t) where id = new.opportunity_id;
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Targets: only MD / super admin; full revision history
-- ---------------------------------------------------------------------
create or replace function crm.tg_target_guard() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  perform crm.require_perm('targets.manage');
  if tg_op = 'DELETE' then return old; end if;
  if not crm.is_selling_user(new.user_id) then raise exception 'Targets can only be set for active sales executives or managers'; end if;
  new.updated_by := crm.uid(); new.updated_at := now();
  return new;
end $$;

create or replace function crm.tg_target_history() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  if tg_op = 'DELETE' then
    insert into crm.target_revisions(target_id, user_id, category_id, month_start, old_amount, new_amount, reason, changed_by)
    values (old.id, old.user_id, old.category_id, old.month_start, old.amount_inr, null, nullif(current_setting('app.reason', true), ''), crm.uid());
    return old;
  end if;
  if tg_op = 'INSERT' or new.amount_inr is distinct from old.amount_inr then
    insert into crm.target_revisions(target_id, user_id, category_id, month_start, old_amount, new_amount, reason, changed_by)
    values (new.id, new.user_id, new.category_id, new.month_start, case when tg_op = 'UPDATE' then old.amount_inr end, new.amount_inr,
            nullif(current_setting('app.reason', true), ''), crm.uid());
  end if;
  return new;
end $$;

-- Set many monthly targets in one call: [{user_id, category_id, month_start, amount_inr}]
create or replace function crm.save_targets(p_rows jsonb, p_reason text) returns int language plpgsql set search_path = crm, public, extensions as $$
declare n int;
begin
  perform crm.require_perm('targets.manage');
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required when setting or revising targets'; end if;
  perform set_config('app.reason', p_reason, true);
  insert into crm.sales_targets(user_id, category_id, month_start, amount_inr)
  select (r->>'user_id')::uuid, (r->>'category_id')::uuid, (r->>'month_start')::date, (r->>'amount_inr')::numeric
    from jsonb_array_elements(p_rows) r
  on conflict (user_id, category_id, month_start) do update set amount_inr = excluded.amount_inr
    where crm.sales_targets.amount_inr is distinct from excluded.amount_inr;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Authentication (demo). On Supabase this is replaced by Supabase Auth.
-- ---------------------------------------------------------------------
create or replace function crm.authenticate(p_email text, p_password text) returns uuid language plpgsql security definer set search_path = crm, public, extensions as $$
declare u crm.users; tok uuid;
begin
  select * into u from crm.users where lower(email) = lower(trim(p_email));
  if not found or u.password_hash is null or u.password_hash <> crypt(p_password, u.password_hash) then
    raise exception 'Incorrect e-mail or password' using errcode = '28P01';
  end if;
  if not u.is_active then raise exception 'This account is deactivated. Contact your CRM administrator.' using errcode = '28000'; end if;
  delete from crm.sessions where user_id = u.id and expires_at < now();
  insert into crm.sessions(user_id) values (u.id) returning token into tok;
  update crm.users set last_login_at = now() where id = u.id;
  return tok;
end $$;

create or replace function crm.resolve_session(p_token uuid) returns uuid language sql stable security definer set search_path = crm, public, extensions as $$
  select s.user_id from crm.sessions s join crm.users u on u.id = s.user_id
   where s.token = p_token and s.expires_at > now() and u.is_active
$$;

create or replace function crm.set_password(p_user uuid, p_password text) returns void language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  if p_user <> crm.uid() then perform crm.require_perm('admin.users'); end if;
  if length(p_password) < 8 then raise exception 'Passwords must be at least 8 characters'; end if;
  update crm.users set password_hash = crypt(p_password, gen_salt('bf', 8)) where id = p_user;
  delete from crm.sessions where user_id = p_user and p_user <> crm.uid();
end $$;

-- ---------------------------------------------------------------------
-- Wire up triggers
-- ---------------------------------------------------------------------
create trigger t_upd before update on crm.customers     for each row execute function crm.tg_updated_at();
create trigger t_upd before update on crm.leads         for each row execute function crm.tg_updated_at();
create trigger t_upd before update on crm.opportunities for each row execute function crm.tg_updated_at();
create trigger t_upd before update on crm.samples       for each row execute function crm.tg_updated_at();
create trigger t_upd before update on crm.quotations    for each row execute function crm.tg_updated_at();
create trigger t_upd before update on crm.sales_orders  for each row execute function crm.tg_updated_at();

create trigger a_owner before insert or update on crm.customers     for each row execute function crm.tg_owner_guard();
create trigger a_owner before insert or update on crm.leads         for each row execute function crm.tg_owner_guard();
create trigger a_owner before insert or update on crm.opportunities for each row execute function crm.tg_owner_guard();
create trigger a_owner before insert or update on crm.samples       for each row execute function crm.tg_owner_guard();
create trigger a_owner before insert or update on crm.quotations    for each row execute function crm.tg_owner_guard();
create trigger a_owner before insert or update on crm.sales_orders  for each row execute function crm.tg_owner_guard();

create trigger b_dup before insert or update of legal_name, country, tax_id on crm.customers for each row execute function crm.tg_customer_dup();

create trigger b_rules before insert or update on crm.leads for each row execute function crm.tg_lead_rules();
create trigger c_after after insert on crm.leads for each row execute function crm.tg_lead_after();

create trigger b_rules before insert or update on crm.opportunities for each row execute function crm.tg_opp_rules();
create trigger c_after after insert or update on crm.opportunities for each row execute function crm.tg_opp_after();
create constraint trigger credit_total after insert or update or delete on crm.opportunity_credits
  deferrable initially deferred for each row execute function crm.tg_opp_credit_check();

create trigger b_rules before insert or update on crm.quotations for each row execute function crm.tg_quote_rules();
create trigger b_total before update of subtotal, discount_pct, tax_pct, freight, packaging on crm.quotations for each row execute function crm.tg_quote_recalc_self();
create trigger c_items after insert or update or delete on crm.quotation_items for each row execute function crm.tg_quote_item_after();

create trigger b_rules before insert on crm.sales_orders for each row execute function crm.tg_order_rules();
create trigger c_after after insert or update on crm.sales_orders for each row execute function crm.tg_order_after();
create trigger c_items after insert or update or delete on crm.sales_order_items for each row execute function crm.tg_order_item_after();
create constraint trigger credit_total after insert or update or delete on crm.order_credits
  deferrable initially deferred for each row execute function crm.tg_order_credit_check();

create trigger b_rules before update on crm.samples for each row execute function crm.tg_sample_rules();
create trigger c_after after insert or update on crm.activities for each row execute function crm.tg_activity_after();
create trigger a_guard before insert or update or delete on crm.sales_targets for each row execute function crm.tg_target_guard();
create trigger z_history after insert or update or delete on crm.sales_targets for each row execute function crm.tg_target_history();

create trigger z_audit after insert or update or delete on crm.customers     for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.leads         for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.opportunities for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.quotations    for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.sales_orders  for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.samples       for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.users         for each row execute function crm.tg_audit();
create trigger z_audit after insert or update or delete on crm.products      for each row execute function crm.tg_audit();
