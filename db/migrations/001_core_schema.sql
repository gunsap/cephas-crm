-- =====================================================================
-- Cephas Medicals Group CRM — core relational schema (PostgreSQL 15+)
-- Runs unchanged on Supabase Postgres and on PGlite (in-browser demo).
-- Every business rule that matters is enforced here, not only in the UI.
-- =====================================================================
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create schema if not exists crm;
set search_path = crm, public, extensions;

-- ---------------------------------------------------------------------
-- Settings, currencies, exchange rates
-- ---------------------------------------------------------------------
create table crm.app_settings (
  key         text primary key,
  value       jsonb not null,
  description text
);

create table crm.currencies (
  code   char(3) primary key check (code ~ '^[A-Z]{3}$'),
  name   text not null,
  symbol text not null
);

-- rate_to_inr: 1 unit of currency = rate_to_inr INR (reporting currency)
create table crm.exchange_rates (
  id             uuid primary key default gen_random_uuid(),
  currency       char(3) not null references crm.currencies(code),
  rate_to_inr    numeric(14,6) not null check (rate_to_inr > 0),
  effective_from date not null,
  unique (currency, effective_from)
);

-- ---------------------------------------------------------------------
-- Organisation: group companies and business units
-- ---------------------------------------------------------------------
create table crm.companies (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  short_name  text not null,
  website     text,
  address     text,
  certifications text[] not null default '{}',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table crm.business_units (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references crm.companies(id),
  name        text not null,
  location    text,
  unique (company_id, name)
);

-- ---------------------------------------------------------------------
-- Users, roles and granular permissions
-- ---------------------------------------------------------------------
create table crm.roles (
  code        text primary key,
  name        text not null,
  description text,
  sort        int not null default 0
);

create table crm.permissions (
  code        text primary key,
  description text not null
);

create table crm.role_permissions (
  role_code       text not null references crm.roles(code) on delete cascade,
  permission_code text not null references crm.permissions(code) on delete cascade,
  primary key (role_code, permission_code)
);

create table crm.users (
  id             uuid primary key default gen_random_uuid(),
  email          text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name      text not null,
  title          text,
  role_code      text not null references crm.roles(code),
  manager_id     uuid references crm.users(id),
  phone          text,
  avatar_color   text not null default '#0f766e',
  approval_limit_pct numeric(5,2) not null default 5 check (approval_limit_pct between 0 and 100),
  password_hash  text,
  is_active      boolean not null default true,
  in_round_robin boolean not null default true,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now()
);
create index on crm.users(role_code);
create index on crm.users(manager_id);

create table crm.sessions (
  token      uuid primary key default gen_random_uuid(),
  user_id    uuid not null references crm.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours'
);

-- ---------------------------------------------------------------------
-- Product master: category -> family -> product -> variant
-- Categories are the level at which targets, pipelines and dashboards run.
-- ---------------------------------------------------------------------
create table crm.product_categories (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references crm.companies(id),
  code        text not null unique,
  name        text not null,
  unit_label  text not null default 'units',      -- e.g. "pairs" for gloves
  color       text not null default '#0f766e',
  sort        int not null default 0,
  is_active   boolean not null default true
);

create table crm.product_families (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references crm.product_categories(id),
  name        text not null,
  description text,
  sort        int not null default 0,
  unique (category_id, name)
);

-- Flexible attribute management per category (no code change to add one)
create table crm.attribute_definitions (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references crm.product_categories(id),
  key         text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  label       text not null,
  data_type   text not null check (data_type in ('text','number','select','multiselect','boolean')),
  options     text[] not null default '{}',
  unit        text,
  is_analytic boolean not null default false,       -- drives demand analytics (length, thickness...)
  sort        int not null default 0,
  unique (category_id, key)
);

create table crm.products (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references crm.product_families(id),
  model_code      text not null unique,
  name            text not null,
  description     text,
  attributes      jsonb not null default '{}',
  certifications  text[] not null default '{}',
  applications    text,
  base_price      numeric(14,4) not null default 0 check (base_price >= 0),
  price_currency  char(3) not null default 'INR' references crm.currencies(code),
  uom             text not null default 'pair',
  moq             numeric(14,2) not null default 0 check (moq >= 0),
  lead_time_days  int not null default 30 check (lead_time_days >= 0),
  sample_available boolean not null default true,
  customisable    boolean not null default false,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create index on crm.products(family_id);

create table crm.product_variants (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references crm.products(id) on delete cascade,
  sku         text not null unique,
  attributes  jsonb not null default '{}',
  price       numeric(14,4) check (price >= 0),
  is_active   boolean not null default true
);

-- ---------------------------------------------------------------------
-- Unified customer master (one ID per customer across the whole group)
-- ---------------------------------------------------------------------
create sequence crm.seq_customer start 1001;
create table crm.customers (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique default ('CUS-' || nextval('crm.seq_customer')),
  legal_name        text not null check (length(trim(legal_name)) > 1),
  trading_name      text,
  norm_name         text generated always as (
                      regexp_replace(lower(legal_name), '(\m(pvt|private|ltd|limited|llc|inc|gmbh|co|corp|corporation|plc|the|and|sa|bv)\M)|[^a-z0-9]', '', 'g')
                    ) stored,
  customer_type     text not null,
  industry          text,
  country           text not null,
  state             text,
  city              text,
  registered_address text,
  billing_address   text,
  shipping_address  text,
  website           text,
  tax_id            text,
  currency          char(3) not null default 'INR' references crm.currencies(code),
  payment_terms     text,
  credit_days       int check (credit_days >= 0),
  annual_potential  numeric(16,2) check (annual_potential >= 0),
  owner_id          uuid not null references crm.users(id),
  status            text not null default 'Prospect' check (status in ('Prospect','Active','Dormant','Inactive','Blacklisted')),
  key_account_tier  text not null default 'Standard' check (key_account_tier in ('Strategic','Key','Growth','Standard')),
  is_sample         boolean not null default false,
  created_by        uuid references crm.users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
-- exact duplicates (same normalised legal name in same country) are rejected outright
create unique index customers_no_dup on crm.customers(norm_name, lower(country));
create index on crm.customers(owner_id);
create index customers_name_trgm on crm.customers using gin (legal_name gin_trgm_ops);

create table crm.customer_contacts (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references crm.customers(id) on delete cascade,
  full_name   text not null,
  designation text,
  email       text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone       text,
  is_primary  boolean not null default false,
  notes       text,
  created_at  timestamptz not null default now()
);
create index on crm.customer_contacts(customer_id);
create unique index one_primary_contact on crm.customer_contacts(customer_id) where is_primary;

-- Separate product-category relationship under the same customer profile
create table crm.customer_category_relationships (
  customer_id     uuid not null references crm.customers(id) on delete cascade,
  category_id     uuid not null references crm.product_categories(id),
  status          text not null default 'Prospect' check (status in ('Prospect','Active','Dormant','Lost')),
  owner_id        uuid references crm.users(id),
  first_enquiry_at date,
  first_order_at  date,
  last_order_at   date,
  primary key (customer_id, category_id)
);

-- ---------------------------------------------------------------------
-- Campaigns, lead sources, leads
-- ---------------------------------------------------------------------
create table crm.lead_sources (
  id     uuid primary key default gen_random_uuid(),
  name   text not null unique,
  channel text not null default 'Inbound',
  sort   int not null default 0
);

create sequence crm.seq_campaign start 101;
create table crm.campaigns (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique default ('CMP-' || nextval('crm.seq_campaign')),
  name        text not null,
  campaign_type text not null check (campaign_type in ('Email Campaign','LinkedIn Campaign','Exhibition','International Trade Show','Product Launch','Distributor Development','Digital Marketing')),
  category_id uuid references crm.product_categories(id),
  start_date  date not null,
  end_date    date,
  budget_inr  numeric(14,2) not null default 0 check (budget_inr >= 0),
  status      text not null default 'Planned' check (status in ('Planned','Active','Completed','Cancelled')),
  owner_id    uuid not null references crm.users(id),
  description text,
  is_sample   boolean not null default false,
  check (end_date is null or end_date >= start_date)
);

create sequence crm.seq_lead start 10001;
create table crm.leads (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default ('LD-' || nextval('crm.seq_lead')),
  company_name    text not null check (length(trim(company_name)) > 1),
  contact_person  text not null,
  designation     text,
  email           text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  mobile          text,
  country         text not null,
  state           text,
  city            text,
  website         text,
  customer_type   text,
  industry        text,
  category_id     uuid not null references crm.product_categories(id),
  product_id      uuid references crm.products(id),
  interested_products text,
  est_quantity    numeric(14,2) check (est_quantity >= 0),
  est_value       numeric(16,2) check (est_value >= 0),
  currency        char(3) not null default 'INR' references crm.currencies(code),
  source_id       uuid not null references crm.lead_sources(id),
  campaign_id     uuid references crm.campaigns(id),
  owner_id        uuid not null references crm.users(id),   -- primary sales executive (rule 8)
  priority        text not null default 'Medium' check (priority in ('Low','Medium','High','Hot')),
  expected_close  date,
  description     text,
  status          text not null default 'New' check (status in ('New','Assigned','Contacted','Engaged','Qualified','Nurturing','Converted','Disqualified')),
  score           int not null default 0 check (score between 0 and 100),
  disqualify_reason text,
  customer_id     uuid references crm.customers(id),
  opportunity_id  uuid,
  first_contacted_at timestamptz,
  last_activity_at timestamptz,
  converted_at    timestamptz,
  is_sample       boolean not null default false,
  created_by      uuid references crm.users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (status <> 'Disqualified' or disqualify_reason is not null),
  check (status <> 'Converted' or customer_id is not null)
);
create index on crm.leads(owner_id);
create index on crm.leads(category_id);
create index on crm.leads(status);
create index on crm.leads(created_at);
create index leads_name_trgm on crm.leads using gin (company_name gin_trgm_ops);

-- ---------------------------------------------------------------------
-- Opportunities, configurable stages, sales-credit split, competitors
-- ---------------------------------------------------------------------
create table crm.opportunity_stages (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid references crm.product_categories(id),     -- null = applies to all categories
  name        text not null,
  seq         int not null,
  probability int not null check (probability between 0 and 100),
  is_won      boolean not null default false,
  is_lost     boolean not null default false,
  stall_days  int not null default 21,
  check (not (is_won and is_lost))
);
create unique index on crm.opportunity_stages (coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid), name);

create table crm.competitors (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  country     text,
  website     text,
  strengths   text,
  weaknesses  text,
  categories  text[] not null default '{}'
);

create sequence crm.seq_opp start 5001;
create table crm.opportunities (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default ('OP-' || nextval('crm.seq_opp')),
  title           text not null,
  customer_id     uuid not null references crm.customers(id),
  contact_id      uuid references crm.customer_contacts(id),
  category_id     uuid not null references crm.product_categories(id),
  product_id      uuid references crm.products(id),
  requirement     text,
  quantity        numeric(14,2) not null default 0 check (quantity >= 0),
  unit_price      numeric(14,4) not null default 0 check (unit_price >= 0),
  value           numeric(16,2) generated always as (round(quantity * unit_price, 2)) stored,
  currency        char(3) not null default 'INR' references crm.currencies(code),
  expected_close  date not null,
  stage_id        uuid not null references crm.opportunity_stages(id),
  probability     int not null default 10 check (probability between 0 and 100),
  owner_id        uuid not null references crm.users(id),   -- primary sales executive (rule 8)
  lead_id         uuid references crm.leads(id),
  campaign_id     uuid references crm.campaigns(id),
  next_action     text,
  next_action_date date,
  loss_reason     text,
  win_reason      text,
  stage_changed_at timestamptz not null default now(),
  last_activity_at timestamptz,
  closed_at       timestamptz,
  is_sample       boolean not null default false,
  created_by      uuid references crm.users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table crm.leads add constraint leads_opp_fk foreign key (opportunity_id) references crm.opportunities(id);
create index on crm.opportunities(owner_id);
create index on crm.opportunities(category_id);
create index on crm.opportunities(customer_id);
create index on crm.opportunities(stage_id);
create index on crm.opportunities(expected_close);

-- Sales-credit split: shares must total exactly 100% per opportunity (enforced by deferred trigger)
create table crm.opportunity_credits (
  opportunity_id uuid not null references crm.opportunities(id) on delete cascade,
  user_id        uuid not null references crm.users(id),
  share_pct      numeric(5,2) not null check (share_pct > 0 and share_pct <= 100),
  role           text not null default 'Primary' check (role in ('Primary','Co-seller','Technical support','Key account')),
  primary key (opportunity_id, user_id)
);
create index on crm.opportunity_credits(user_id);

create table crm.opportunity_competitors (
  id              uuid primary key default gen_random_uuid(),
  opportunity_id  uuid not null references crm.opportunities(id) on delete cascade,
  competitor_id   uuid not null references crm.competitors(id),
  competitor_product text,
  competitor_price numeric(14,4),
  price_currency  char(3) references crm.currencies(code),
  is_existing_supplier boolean not null default false,
  customer_preference_reason text,
  our_advantage   text,
  unique (opportunity_id, competitor_id)
);

-- ---------------------------------------------------------------------
-- Samples
-- ---------------------------------------------------------------------
create sequence crm.seq_sample start 701;
create table crm.samples (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default ('SMP-' || nextval('crm.seq_sample')),
  customer_id     uuid not null references crm.customers(id),
  opportunity_id  uuid references crm.opportunities(id),
  product_id      uuid not null references crm.products(id),
  specification   text,
  quantity        numeric(12,2) not null check (quantity > 0),
  status          text not null default 'Requested' check (status in ('Requested','Internal Review','Preparation','Dispatched','Received','Evaluation Pending','Approved','Rejected')),
  requested_at    date not null default current_date,
  dispatch_date   date,
  courier         text,
  tracking_number text,
  received_date   date,
  expected_feedback_date date,
  evaluation_result text,
  customer_comments text,
  owner_id        uuid not null references crm.users(id),
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (status not in ('Dispatched','Received','Evaluation Pending','Approved','Rejected') or dispatch_date is not null)
);
create index on crm.samples(owner_id);

-- ---------------------------------------------------------------------
-- Quotations (versioned) and items
-- ---------------------------------------------------------------------
create table crm.quotations (
  id              uuid primary key default gen_random_uuid(),
  number          text not null,
  version         int not null default 1 check (version >= 1),
  is_latest       boolean not null default true,
  customer_id     uuid not null references crm.customers(id),
  contact_id      uuid references crm.customer_contacts(id),
  opportunity_id  uuid references crm.opportunities(id),
  category_id     uuid not null references crm.product_categories(id),
  owner_id        uuid not null references crm.users(id),
  currency        char(3) not null default 'INR' references crm.currencies(code),
  quote_date      date not null default current_date,
  valid_until     date not null,
  status          text not null default 'Draft' check (status in ('Draft','Internal Review','Approval Pending','Approved','Sent','Negotiation','Accepted','Rejected','Expired','Superseded')),
  discount_pct    numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  tax_pct         numeric(5,2) not null default 0 check (tax_pct between 0 and 100),
  freight         numeric(14,2) not null default 0 check (freight >= 0),
  packaging       numeric(14,2) not null default 0 check (packaging >= 0),
  subtotal        numeric(16,2) not null default 0,
  total           numeric(16,2) not null default 0,
  payment_terms   text,
  delivery_terms  text,
  incoterms       text,
  lead_time       text,
  special_conditions text,
  rejection_reason text,
  needs_approval  boolean not null default false,
  approved_by     uuid references crm.users(id),
  approved_at     timestamptz,
  sent_at         timestamptz,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (number, version),
  check (valid_until >= quote_date),
  check (status <> 'Rejected' or rejection_reason is not null)
);
create unique index one_latest_quote on crm.quotations(number) where is_latest;
create index on crm.quotations(owner_id);

create table crm.quotation_items (
  id            uuid primary key default gen_random_uuid(),
  quotation_id  uuid not null references crm.quotations(id) on delete cascade,
  line_no       int not null,
  product_id    uuid references crm.products(id),
  description   text not null,
  specification text,
  quantity      numeric(14,2) not null check (quantity > 0),
  uom           text not null default 'pair',
  unit_price    numeric(14,4) not null check (unit_price >= 0),
  discount_pct  numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  amount        numeric(16,2) generated always as (round(quantity * unit_price * (1 - discount_pct/100), 2)) stored,
  unique (quotation_id, line_no)
);

-- ---------------------------------------------------------------------
-- Sales orders (ERP remains system of record for dispatch/invoice/collection)
-- ---------------------------------------------------------------------
create sequence crm.seq_order start 3001;
create table crm.sales_orders (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default ('SO-' || nextval('crm.seq_order')),
  customer_po     text not null,
  customer_id     uuid not null references crm.customers(id),
  opportunity_id  uuid references crm.opportunities(id),
  quotation_id    uuid references crm.quotations(id),
  category_id     uuid not null references crm.product_categories(id),
  owner_id        uuid not null references crm.users(id),
  order_date      date not null,
  expected_delivery date,
  currency        char(3) not null default 'INR' references crm.currencies(code),
  fx_rate         numeric(14,6) not null default 1 check (fx_rate > 0),   -- snapshot at order date
  total           numeric(16,2) not null default 0,
  total_inr       numeric(18,2) generated always as (round(total * fx_rate, 2)) stored,
  payment_terms   text,
  delivery_terms  text,
  status          text not null default 'PO Received' check (status in ('PO Received','Order Confirmation','Production Coordination','Ready for Dispatch','Dispatched','Delivered','Closed','Cancelled')),
  erp_reference   text,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (customer_id, customer_po)
);
create index on crm.sales_orders(order_date);
create index on crm.sales_orders(category_id);
create index on crm.sales_orders(owner_id);

create table crm.sales_order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references crm.sales_orders(id) on delete cascade,
  product_id  uuid not null references crm.products(id),
  variant_attrs jsonb not null default '{}',
  quantity    numeric(14,2) not null check (quantity > 0),
  unit_price  numeric(14,4) not null check (unit_price >= 0),
  amount      numeric(16,2) generated always as (round(quantity * unit_price, 2)) stored
);
create index on crm.sales_order_items(order_id);

-- Revenue credit per order (copied from opportunity split); shares total exactly 100%
create table crm.order_credits (
  order_id  uuid not null references crm.sales_orders(id) on delete cascade,
  user_id   uuid not null references crm.users(id),
  share_pct numeric(5,2) not null check (share_pct > 0 and share_pct <= 100),
  primary key (order_id, user_id)
);
create index on crm.order_credits(user_id);

-- ---------------------------------------------------------------------
-- Activities and follow-ups
-- ---------------------------------------------------------------------
create table crm.activities (
  id              uuid primary key default gen_random_uuid(),
  activity_type   text not null check (activity_type in ('Phone Call','Email','WhatsApp','Customer Visit','Online Meeting','Product Presentation','Technical Discussion','Sample Follow-up','Quotation Follow-up','Negotiation','Exhibition Meeting')),
  subject         text not null,
  notes           text,
  due_at          timestamptz not null,
  completed_at    timestamptz,
  outcome         text,
  next_action     text,
  owner_id        uuid not null references crm.users(id),
  lead_id         uuid references crm.leads(id) on delete cascade,
  customer_id     uuid references crm.customers(id) on delete cascade,
  opportunity_id  uuid references crm.opportunities(id) on delete cascade,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now(),
  -- every activity must be linked to a lead, customer or opportunity
  check (num_nonnulls(lead_id, customer_id, opportunity_id) >= 1)
);
create index on crm.activities(owner_id, due_at);
create index on crm.activities(customer_id);
create index on crm.activities(opportunity_id);
create index on crm.activities(lead_id);

-- ---------------------------------------------------------------------
-- Targets: MD sets monthly target per executive x product category.
-- Quarterly and annual are always derived (never stored) => cannot drift.
-- ---------------------------------------------------------------------
create table crm.sales_targets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references crm.users(id),
  category_id uuid not null references crm.product_categories(id),
  month_start date not null check (extract(day from month_start) = 1),
  amount_inr  numeric(16,2) not null check (amount_inr >= 0),
  updated_by  uuid references crm.users(id),
  updated_at  timestamptz not null default now(),
  unique (user_id, category_id, month_start)
);

create table crm.target_revisions (
  id          bigint generated always as identity primary key,
  target_id   uuid,
  user_id     uuid not null,
  category_id uuid not null,
  month_start date not null,
  old_amount  numeric(16,2),
  new_amount  numeric(16,2),
  reason      text,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Notifications, attachments, audit log, integration outbox
-- ---------------------------------------------------------------------
create table crm.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references crm.users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  entity      text,
  entity_id   uuid,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on crm.notifications(user_id, read_at);

create table crm.attachments (
  id          uuid primary key default gen_random_uuid(),
  entity      text not null check (entity in ('lead','customer','opportunity','quotation','sample','product','order')),
  entity_id   uuid not null,
  file_name   text not null,
  mime_type   text not null,
  size_bytes  bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  storage_key text not null,
  doc_type    text not null default 'Other',
  uploaded_by uuid references crm.users(id),
  uploaded_at timestamptz not null default now()
);

create table crm.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   uuid,
  action      text not null,
  changed     jsonb,
  user_id     uuid,
  at          timestamptz not null default now()
);
create index on crm.audit_log(table_name, record_id);
create index on crm.audit_log(at);

-- Webhook / ERP / WhatsApp / e-mail outbox (integration-ready, nothing mandatory)
create table crm.integration_outbox (
  id          bigint generated always as identity primary key,
  event_type  text not null,
  payload     jsonb not null,
  target      text not null default 'webhook',
  status      text not null default 'pending' check (status in ('pending','sent','failed','disabled')),
  created_at  timestamptz not null default now()
);
