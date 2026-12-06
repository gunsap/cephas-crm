-- =====================================================================
-- Reference data: roles, permissions, settings, currencies, group
-- companies, product categories/families/attributes, stages, sources.
-- This is configuration (not sample data). Admins can extend all of it
-- from the Administration screens without code changes.
-- =====================================================================
set search_path = crm, public, extensions;

insert into crm.roles(code, name, description, sort) values
 ('super_admin',   'Super Administrator',        'Unrestricted access, including security configuration', 1),
 ('md',            'Managing Director',          'Group-wide visibility, strategic dashboards, sets sales targets', 2),
 ('sales_manager', 'Sales Head / Sales Manager', 'Manages the sales team, assigns leads, approves quotations', 3),
 ('sales_exec',    'Sales Executive',            'Owns leads, customers, deals and follow-ups', 4),
 ('marketing_exec','Marketing Executive',        'Runs campaigns, captures and distributes leads', 5),
 ('crm_admin',     'CRM Administrator',          'Configures users, masters, workflows and settings', 6);

insert into crm.permissions(code, description) values
 ('records.view_all',     'See every record in the group'),
 ('records.view_team',    'See records owned by direct reports'),
 ('records.reassign',     'Reassign record ownership and sales credit'),
 ('records.delete',       'Delete transactional records'),
 ('leads.view_all',       'See all leads (marketing pool)'),
 ('leads.create',         'Create leads'),
 ('leads.edit',           'Edit leads'),
 ('leads.import',         'Bulk import leads from Excel'),
 ('leads.distribute',     'Run automatic lead distribution'),
 ('customers.create',     'Create customers'),
 ('customers.edit',       'Edit customers and contacts'),
 ('opportunities.manage', 'Create and update opportunities, samples and activities'),
 ('quotations.manage',    'Create and update quotations'),
 ('quotations.approve',   'Approve quotations above an executive''s authority limit'),
 ('orders.manage',        'Record and update sales orders'),
 ('targets.manage',       'Set and revise sales targets'),
 ('targets.view',         'View team targets'),
 ('campaigns.manage',     'Create and manage campaigns'),
 ('reports.view',         'Open the reporting centre'),
 ('reports.export',       'Export reports to Excel / PDF'),
 ('dashboard.md',         'Managing Director dashboard'),
 ('dashboard.team',       'Team comparison dashboard'),
 ('copilot.use',          'Use the AI CRM Copilot'),
 ('audit.view',           'View the audit trail'),
 ('admin.users',          'Manage users and roles'),
 ('admin.masters',        'Manage companies, categories, products and stages'),
 ('admin.settings',       'Manage system settings and integrations');

insert into crm.role_permissions(role_code, permission_code)
select 'super_admin', code from crm.permissions;

insert into crm.role_permissions(role_code, permission_code)
select r, p from (values
 ('md', array['records.view_all','records.reassign','leads.view_all','leads.create','leads.edit','leads.distribute','customers.create','customers.edit',
              'opportunities.manage','quotations.manage','quotations.approve','orders.manage','targets.manage','targets.view','campaigns.manage',
              'reports.view','reports.export','dashboard.md','dashboard.team','copilot.use','audit.view']),
 ('sales_manager', array['records.view_team','records.reassign','leads.create','leads.edit','leads.import','leads.distribute','customers.create',
              'customers.edit','opportunities.manage','quotations.manage','quotations.approve','orders.manage','targets.view','campaigns.manage',
              'reports.view','reports.export','dashboard.team','copilot.use']),
 ('sales_exec', array['leads.create','leads.edit','customers.create','customers.edit','opportunities.manage','quotations.manage','orders.manage',
              'reports.view','copilot.use']),
 ('marketing_exec', array['leads.view_all','leads.create','leads.edit','leads.import','leads.distribute','campaigns.manage','reports.view','copilot.use']),
 ('crm_admin', array['records.view_all','records.reassign','records.delete','leads.view_all','leads.import','leads.distribute','customers.edit',
              'reports.view','reports.export','audit.view','admin.users','admin.masters','admin.settings'])
) v(r, ps), unnest(ps) p;

insert into crm.app_settings(key, value, description) values
 ('fy_start_month',            '4',            'Financial year start month (4 = April, Indian FY)'),
 ('reporting_currency',        '"INR"',        'Consolidation currency'),
 ('home_country',              '"India"',      'Sales outside this country count as export'),
 ('lead_distribution',         '"round_robin"','round_robin or load_balanced'),
 ('lead_sla_hours',            '24',           'A new lead must be contacted within this many hours'),
 ('high_value_threshold_inr',  '2500000',      'Opportunities at or above this value raise management alerts'),
 ('quote_approval_value_inr',  '5000000',      'Quotations above this value always need approval'),
 ('target_alert_pct',          '70',           'Alert when achievement falls below this % of pro-rata target'),
 ('stalled_days',              '21',           'Days without stage movement before a deal counts as stalled'),
 ('dormant_days',              '120',          'Days without an order before a customer counts as dormant'),
 ('followup_compliance_min',   '80',           'Minimum % of follow-ups completed on time'),
 ('ranking_weights',           '{"achievement":40,"revenue":20,"conversion":15,"pipeline":10,"followup":10,"new_customers":5}', 'Executive ranking score weights (must total 100)'),
 ('email_notifications',       'false',        'Send notification e-mails (requires an SMTP / e-mail integration)'),
 ('webhooks_enabled',          'false',        'Deliver integration events (ERP, WhatsApp, BI) from the outbox');

insert into crm.currencies(code, name, symbol) values
 ('INR','Indian Rupee','₹'), ('USD','US Dollar','$'), ('EUR','Euro','€'), ('GBP','Pound Sterling','£'),
 ('AED','UAE Dirham','AED'), ('AUD','Australian Dollar','A$'), ('SGD','Singapore Dollar','S$'), ('JPY','Japanese Yen','¥');

insert into crm.exchange_rates(currency, rate_to_inr, effective_from) values
 ('USD', 83.20, '2025-04-01'), ('EUR', 90.10, '2025-04-01'), ('GBP', 105.40, '2025-04-01'), ('AED', 22.65, '2025-04-01'),
 ('AUD', 54.80, '2025-04-01'), ('SGD', 61.90, '2025-04-01'), ('JPY', 0.56, '2025-04-01'),
 ('USD', 84.60, '2025-10-01'), ('EUR', 92.30, '2025-10-01'), ('GBP', 108.20, '2025-10-01'),
 ('USD', 86.40, '2026-04-01'), ('EUR', 94.10, '2026-04-01'), ('GBP', 110.30, '2026-04-01'), ('AED', 23.50, '2026-04-01'),
 ('USD', 87.10, '2026-10-01'), ('EUR', 95.20, '2026-10-01'), ('GBP', 111.60, '2026-10-01');

-- Group companies
insert into crm.companies(code, name, short_name, website, address, certifications) values
 ('CML', 'Cephas Medical Pvt Ltd', 'Cephas Medical', 'https://www.cephasmedical.net', 'B13, MEPZ SEZ, Tambaram, Chennai 600045',
  array['ISO 13485:2016','USFDA registered','CE','UKCA']),
 ('CST', 'Cephas Safe Tech', 'Cephas Safe Tech', 'https://www.cephassafetech.com', 'SIDCO Industrial Estate, Virudhunagar, Tamil Nadu',
  array['ISO 9001:2015','CE','UKCA','SEDEX / SMETA','ZED Gold']);

insert into crm.business_units(company_id, name, location)
select id, n, l from crm.companies c, (values
 ('CML','Medical Devices Plant','MEPZ SEZ, Chennai'), ('CML','Injection Moulding Unit','Thirumudivakkam, Kancheepuram'),
 ('CST','Glove Dipping Lines','Virudhunagar')) v(cc, n, l) where c.code = v.cc;

insert into crm.product_categories(company_id, code, name, unit_label, color, sort)
select c.id, v.code, v.name, v.unit, v.color, v.sort from crm.companies c join (values
 ('CST','GLV','Industrial Safety Gloves','pairs','#0e7490',1),
 ('CML','MED','Medical Devices','units','#7c3aed',2),
 ('CML','PLS','Medical Plastics & Components','pcs','#c2410c',3)) v(cc, code, name, unit, color, sort) on v.cc = c.code;

insert into crm.product_families(category_id, name, sort)
select pc.id, f.name, f.sort from crm.product_categories pc join (values
 ('GLV','Chemical Resistant Nitrile Gloves',1), ('GLV','Flock-Lined Nitrile Gloves',2), ('GLV','Unlined Nitrile Gloves',3),
 ('GLV','Cut-Resistant Gloves',4), ('GLV','General Purpose Gloves',5), ('GLV','Anti-Static Gloves',6), ('GLV','Oil Grip Gloves',7),
 ('GLV','Customised Industrial Safety Gloves',8), ('GLV','OEM and Private Label Manufacturing',9),
 ('MED','Male External Catheters – Silicone',1), ('MED','Male External Catheters – Latex',2), ('MED','Specialty Dipped Products',3),
 ('MED','Other Medical Devices',4), ('MED','OEM / Contract Manufacturing',5), ('MED','Private Label Products',6),
 ('PLS','Plastic Injection Moulded Components',1), ('PLS','Medical Plastic Components',2), ('PLS','Rubber Moulded Components',3),
 ('PLS','Customised Components',4), ('PLS','Contract Manufacturing',5), ('PLS','New Product Development',6)
) f(cat, name, sort) on f.cat = pc.code;

insert into crm.attribute_definitions(category_id, key, label, data_type, options, unit, is_analytic, sort)
select pc.id, a.key, a.label, a.dt, a.opts, a.unit, a.analytic, a.sort from crm.product_categories pc join (values
 ('GLV','length','Length','select',array['13 inch','15 inch','18 inch'],null,true,1),
 ('GLV','thickness','Thickness','select',array['11 mil','13 mil','15 mil','18 mil'],null,true,2),
 ('GLV','lining','Lining','select',array['Flock-lined','Unlined','Knitted liner'],null,true,3),
 ('GLV','sizes','Sizes','multiselect',array['S','M','L','XL','XXL'],null,true,4),
 ('GLV','material','Material','select',array['Nitrile','Nitrile on polyester','PU on nylon','HPPE blend','Carbon fibre nylon'],null,false,5),
 ('GLV','colour','Colour','select',array['Green','Blue','Black','Grey','White','Orange'],null,false,6),
 ('GLV','packaging','Packaging','text',array[]::text[],null,false,7),
 ('GLV','standards','Standards','text',array[]::text[],null,false,8),
 ('MED','size_mm','Size','multiselect',array['25 mm','29 mm','32 mm','36 mm','41 mm'],null,true,1),
 ('MED','material','Material','select',array['Silicone','Latex','Polyurethane','PVC'],null,true,2),
 ('MED','adhesive','Adhesive','select',array['Self-adhesive','Non-adhesive','Adhesive strip'],null,true,3),
 ('MED','packaging','Packaging','text',array[]::text[],null,false,4),
 ('MED','sterility','Sterility','select',array['Sterile (EO)','Non-sterile'],null,false,5),
 ('MED','regulatory','Regulatory','text',array[]::text[],null,false,6),
 ('PLS','process','Process','select',array['Injection moulding','Insert moulding','Overmoulding','Compression moulding','Assembly'],null,true,1),
 ('PLS','material','Material','select',array['PP','PE','ABS','PC','Medical-grade PVC','Silicone rubber','EPDM','Nylon'],null,true,2),
 ('PLS','dimensions','Dimensions','text',array[]::text[],'mm',false,3),
 ('PLS','tonnage','Machine tonnage','select',array['80 T','100 T','120 T','150 T'],null,false,4),
 ('PLS','drawing_ref','Drawing reference','text',array[]::text[],null,false,5),
 ('PLS','cleanroom','Clean-room moulding','boolean',array[]::text[],null,false,6)
) a(cat, key, label, dt, opts, unit, analytic, sort) on a.cat = pc.code;

-- Default (all-category) opportunity pipeline
insert into crm.opportunity_stages(category_id, name, seq, probability, is_won, is_lost, stall_days) values
 (null,'Prospecting',1,5,false,false,21), (null,'Initial Discussion',2,10,false,false,21), (null,'Requirement Understanding',3,20,false,false,21),
 (null,'Technical Evaluation',4,30,false,false,21), (null,'Sample Requested',5,35,false,false,14), (null,'Sample Submitted',6,40,false,false,21),
 (null,'Sample Evaluation',7,50,false,false,30), (null,'Commercial Negotiation',8,60,false,false,21), (null,'Quotation Submitted',9,70,false,false,21),
 (null,'Purchase Order Awaited',10,85,false,false,14), (null,'Won',11,100,true,false,0), (null,'Lost',12,0,false,true,0);

-- Medical Plastics runs an RFQ / tooling pipeline of its own (configurable stages by category)
insert into crm.opportunity_stages(category_id, name, seq, probability, is_won, is_lost, stall_days)
select pc.id, s.name, s.seq, s.p, s.w, s.l, s.sd from crm.product_categories pc, (values
 ('RFQ Received',1,10,false,false,14), ('Drawing & DFM Review',2,20,false,false,21), ('Tooling & Part Quotation',3,35,false,false,21),
 ('T1 Sample Submission',4,45,false,false,30), ('Sample Approval / PPAP',5,60,false,false,30), ('Commercial Negotiation',6,70,false,false,21),
 ('Purchase Order Awaited',7,85,false,false,14), ('Won',8,100,true,false,0), ('Lost',9,0,false,true,0)
) s(name, seq, p, w, l, sd) where pc.code = 'PLS';

insert into crm.lead_sources(name, channel, sort) values
 ('Company Website','Inbound',1), ('Product Enquiry Forms','Inbound',2), ('IndiaMART','Marketplace',3), ('TradeIndia','Marketplace',4),
 ('LinkedIn','Social',5), ('Exhibitions and Trade Shows','Events',6), ('International Trade Fairs','Events',7), ('Referrals','Relationship',8),
 ('Existing Customers','Relationship',9), ('Distributors','Channel',10), ('Direct Marketing','Outbound',11), ('Email Campaigns','Outbound',12),
 ('Other Sources','Other',13);
