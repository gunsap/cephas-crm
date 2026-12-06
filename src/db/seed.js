// Sample-data generator for the Cephas CRM demo.
// Every transactional row it creates carries is_sample = true, and every
// sample company/person name is fictitious. Run with app.seeding = on.
// Usage: await seed(db, { today: new Date() })

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** @param {any} db @param {{today?: Date, log?: (m: string) => void}} [opts] */
export async function seed(db, { today = new Date(), log = (_m) => {} } = {}) {
  const R = rng(20261206);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const between = (lo, hi) => lo + R() * (hi - lo);
  const int = (lo, hi) => Math.floor(between(lo, hi + 1));
  const chance = (p) => R() < p;
  const weighted = (pairs) => { const t = pairs.reduce((s, p) => s + p[1], 0); let x = R() * t; for (const [v, w] of pairs) { if ((x -= w) <= 0) return v; } return pairs[0][0]; };
  const DAY = 86400000;
  const T0 = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const d = (offsetDays) => new Date(T0.getTime() + offsetDays * DAY);
  const iso = (dt) => dt.toISOString().slice(0, 10);
  const ts = (dt) => dt.toISOString();
  const fyStart = (dt) => dt.getUTCMonth() >= 3 ? Date.UTC(dt.getUTCFullYear(), 3, 1) : Date.UTC(dt.getUTCFullYear() - 1, 3, 1);
  const prevFY = new Date(fyStart(T0)); prevFY.setUTCFullYear(prevFY.getUTCFullYear() - 1);
  const startDays = Math.round((prevFY.getTime() - T0.getTime()) / DAY);   // negative: start of previous FY

  const q = (sql, params) => db.query(sql, params);
  const one = async (sql, params) => (await q(sql, params)).rows[0];
  const all = async (sql, params) => (await q(sql, params)).rows;

  await db.exec(`set app.seeding = 'on'`);

  // ---------------------------------------------------------------- users
  const pw = (await one(`select crypt('Cephas@2026', gen_salt('bf', 6)) as h`)).h;
  const mk = async (email, name, title, role, color, manager = null, limit = 5) =>
    (await one(`insert into crm.users(email, full_name, title, role_code, avatar_color, manager_id, approval_limit_pct, password_hash)
                values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`, [email, name, title, role, color, manager, limit, pw])).id;
  await mk('admin@cephas.demo', 'Naveen Raj', 'Super Administrator', 'super_admin', '#334155', null, 100);
  const md = await mk('md@cephas.demo', 'Immanuel Thangaiah', 'Managing Director', 'md', '#0f172a', null, 100);
  const mgr = await mk('salesmanager@cephas.demo', 'Suresh Natarajan', 'Head of Sales', 'sales_manager', '#1d4ed8', md, 20);
  await mk('marketing@cephas.demo', 'Divya Krishnan', 'Marketing Executive', 'marketing_exec', '#db2777', mgr);
  await mk('crmadmin@cephas.demo', 'Lakshmi Venkat', 'CRM Administrator', 'crm_admin', '#475569', null, 0);
  const execDefs = [
    ['exec1@cephas.demo', 'Priya Raman', '#0d9488', 1.15], ['exec2@cephas.demo', 'Karthik Subramanian', '#2563eb', 1.0],
    ['exec3@cephas.demo', 'Anitha Joseph', '#9333ea', 0.92], ['exec4@cephas.demo', 'Vignesh Kumar', '#ea580c', 0.85],
    ['exec5@cephas.demo', 'Fatima Begum', '#16a34a', 1.05], ['exec6@cephas.demo', 'Arjun Menon', '#dc2626', 0.7],
  ];
  const execs = [];
  for (const [i, [e, n, c, perf]] of execDefs.entries()) {
    execs.push({ id: await mk(e, n, `Sales Executive ${i + 1}`, 'sales_exec', c, mgr, 7.5), perf, name: n });
  }
  log('users');

  // ---------------------------------------------------------------- products
  const cat = Object.fromEntries((await all(`select code, id from crm.product_categories`)).map((r) => [r.code, r.id]));
  const fam = Object.fromEntries((await all(`select pc.code || ':' || f.name as k, f.id from crm.product_families f join crm.product_categories pc on pc.id = f.category_id`)).map((r) => [r.k, r.id]));
  const P = [
    // code, family key, name, attrs, certs, price INR, uom, moq, lead, applications
    ['CHEM-13', 'GLV:Chemical Resistant Nitrile Gloves', 'Nitrile Chemical Resistant Glove 13"', { length: '13 inch', thickness: '15 mil', lining: 'Flock-lined', sizes: ['S','M','L','XL','XXL'], material: 'Nitrile', colour: 'Green', packaging: '12 pairs / poly bag, 144 pairs / carton', standards: 'EN ISO 374-1:2016 Type A, EN 388 1X01X' }, ['CE CAT III','UKCA','EN ISO 374-1'], 118, 'pair', 1200, 30, 'Chemical handling, pharma, cleaning'],
    ['CHEM-15', 'GLV:Chemical Resistant Nitrile Gloves', 'Nitrile Chemical Resistant Glove 15"', { length: '15 inch', thickness: '15 mil', lining: 'Unlined', sizes: ['S','M','L','XL','XXL'], material: 'Nitrile', colour: 'Green', packaging: '12 pairs / poly bag, 120 pairs / carton', standards: 'EN ISO 374-1:2016 Type A, EN 388' }, ['CE CAT III','UKCA'], 142, 'pair', 1200, 30, 'Wrist and lower-forearm chemical protection'],
    ['CHEM-18', 'GLV:Chemical Resistant Nitrile Gloves', 'Nitrile Chemical Resistant Glove 18"', { length: '18 inch', thickness: '18 mil', lining: 'Unlined', sizes: ['M','L','XL','XXL'], material: 'Nitrile', colour: 'Green', packaging: '12 pairs / poly bag, 96 pairs / carton', standards: 'EN ISO 374-1:2016 Type A, EN 388' }, ['CE CAT III','UKCA'], 176, 'pair', 1000, 35, 'Full forearm protection, petrochemical'],
    ['CHEM-13U', 'GLV:Unlined Nitrile Gloves', 'Unlined Nitrile Glove 13" 11 mil', { length: '13 inch', thickness: '11 mil', lining: 'Unlined', sizes: ['S','M','L','XL'], material: 'Nitrile', colour: 'Green' }, ['CE CAT III'], 96, 'pair', 2400, 25, 'Food processing, light chemicals'],
    ['CHEM-15FL', 'GLV:Flock-Lined Nitrile Gloves', 'Flock-Lined Nitrile Glove 15" 13 mil', { length: '15 inch', thickness: '13 mil', lining: 'Flock-lined', sizes: ['S','M','L','XL','XXL'], material: 'Nitrile', colour: 'Blue' }, ['CE CAT III','UKCA'], 128, 'pair', 1200, 30, 'Janitorial, laboratories'],
    ['CHEM-18FL', 'GLV:Flock-Lined Nitrile Gloves', 'Flock-Lined Nitrile Glove 18" 15 mil', { length: '18 inch', thickness: '15 mil', lining: 'Flock-lined', sizes: ['M','L','XL','XXL'], material: 'Nitrile', colour: 'Green' }, ['CE CAT III'], 168, 'pair', 1000, 35, 'Agro-chemicals, tank cleaning'],
    ['CR-A2', 'GLV:Cut-Resistant Gloves', 'Cut-Resistant Glove Level A2', { length: '13 inch', lining: 'Knitted liner', sizes: ['S','M','L','XL'], material: 'HPPE blend', colour: 'Grey' }, ['CE','EN 388:2016'], 185, 'pair', 1200, 30, 'Sheet metal, glass handling'],
    ['CR-C', 'GLV:Cut-Resistant Gloves', 'Cut-Resistant Glove Level C', { length: '13 inch', lining: 'Knitted liner', sizes: ['M','L','XL'], material: 'HPPE blend', colour: 'Grey' }, ['CE','EN 388:2016'], 245, 'pair', 1000, 35, 'Automotive assembly'],
    ['CR-F', 'GLV:Cut-Resistant Gloves', 'Cut-Resistant Glove Level F', { length: '15 inch', lining: 'Knitted liner', sizes: ['M','L','XL','XXL'], material: 'HPPE blend', colour: 'Black' }, ['CE','EN 388:2016'], 395, 'pair', 600, 40, 'Glass, blade handling'],
    ['CST/LF/W', 'GLV:General Purpose Gloves', 'Lint-Free Glove, Elastic Cuff', { length: '13 inch', lining: 'Unlined', sizes: ['S','M','L','XL'], material: 'Nitrile on polyester', colour: 'White' }, ['CE'], 42, 'pair', 5000, 20, 'Electronics and small parts handling'],
    ['CST/PU-W', 'GLV:General Purpose Gloves', 'PU-Coated Glove, White', { length: '13 inch', lining: 'Knitted liner', sizes: ['S','M','L','XL'], material: 'PU on nylon', colour: 'White' }, ['CE','EN 388'], 38, 'pair', 5000, 20, 'Light assembly'],
    ['CST/PU-G', 'GLV:General Purpose Gloves', 'PU-Coated Breathable Glove, Grey', { length: '13 inch', lining: 'Knitted liner', sizes: ['S','M','L','XL'], material: 'PU on nylon', colour: 'Grey' }, ['CE','EN 388'], 40, 'pair', 5000, 20, 'General handling'],
    ['AS-ESD', 'GLV:Anti-Static Gloves', 'Anti-Static ESD Glove', { length: '13 inch', lining: 'Unlined', sizes: ['S','M','L','XL'], material: 'Carbon fibre nylon', colour: 'Grey' }, ['CE','EN 16350'], 64, 'pair', 3000, 25, 'Electronics, EV assembly'],
    ['OG-13', 'GLV:Oil Grip Gloves', 'Oil Grip Nitrile Glove', { length: '13 inch', thickness: '13 mil', lining: 'Knitted liner', sizes: ['M','L','XL','XXL'], material: 'Nitrile', colour: 'Black' }, ['CE','EN 388'], 88, 'pair', 2400, 25, 'Oil and gas, tyre and rubber'],
    ['CUS-GLV', 'GLV:Customised Industrial Safety Gloves', 'Customised Industrial Glove (per spec)', { material: 'Nitrile', lining: 'Flock-lined' }, ['CE'], 150, 'pair', 3000, 45, 'Customer-specific'],
    ['PL-GLV', 'GLV:OEM and Private Label Manufacturing', 'Private Label Nitrile Glove Programme', { length: '15 inch', thickness: '15 mil', lining: 'Flock-lined', material: 'Nitrile' }, ['CE CAT III'], 120, 'pair', 10000, 50, 'Distributor private label'],
    ['MEC-S', 'MED:Male External Catheters – Silicone', 'Self-Adhesive Silicone Male External Catheter', { size_mm: ['25 mm','29 mm','32 mm','36 mm','41 mm'], material: 'Silicone', adhesive: 'Self-adhesive', sterility: 'Non-sterile', packaging: '30 / box', regulatory: 'USFDA registered, CE, ISO 13485' }, ['ISO 13485','USFDA','CE','UKCA'], 168, 'unit', 3000, 45, 'Continence care'],
    ['MEC-SP', 'MED:Male External Catheters – Silicone', 'Silicone Male External Catheter, Pop-on', { size_mm: ['25 mm','29 mm','32 mm','36 mm'], material: 'Silicone', adhesive: 'Adhesive strip', sterility: 'Non-sterile' }, ['ISO 13485','CE'], 142, 'unit', 3000, 45, 'Continence care'],
    ['MEC-L', 'MED:Male External Catheters – Latex', 'Self-Adhesive Latex Male External Catheter', { size_mm: ['25 mm','29 mm','32 mm','36 mm','41 mm'], material: 'Latex', adhesive: 'Self-adhesive', sterility: 'Non-sterile', packaging: '100 / box' }, ['ISO 13485','USFDA','CE'], 64, 'unit', 5000, 40, 'Continence care'],
    ['AMNICOT', 'MED:Specialty Dipped Products', 'Amnicot Finger Cot (Gynaecology)', { material: 'Latex', sterility: 'Sterile (EO)', packaging: 'Individually pouched' }, ['ISO 13485','CE'], 28, 'unit', 10000, 35, 'Gynaecology / obstetrics'],
    ['RBB-2L', 'MED:Other Medical Devices', 'Rebreathing Bag 2 L', { material: 'Latex', sterility: 'Non-sterile' }, ['ISO 13485','CE'], 310, 'unit', 1000, 40, 'Anaesthesia circuits'],
    ['RBB-3L', 'MED:Other Medical Devices', 'Rebreathing Bag 3 L (latex-free)', { material: 'Silicone', sterility: 'Non-sterile' }, ['ISO 13485','CE'], 420, 'unit', 1000, 40, 'Anaesthesia circuits'],
    ['DIP-BAL', 'MED:Specialty Dipped Products', 'Dipped Silicone Balloon Component', { material: 'Silicone' }, ['ISO 13485'], 35, 'unit', 20000, 50, 'OEM device component'],
    ['OEM-MED', 'MED:OEM / Contract Manufacturing', 'Contract Manufactured Device (per DHF)', { material: 'Silicone' }, ['ISO 13485'], 95, 'unit', 10000, 60, 'OEM programmes'],
    ['PL-MEC', 'MED:Private Label Products', 'Private Label Catheter Programme', { material: 'Silicone', adhesive: 'Self-adhesive' }, ['ISO 13485','USFDA'], 150, 'unit', 10000, 60, 'Distributor brands'],
    ['IM-LUER', 'PLS:Medical Plastic Components', 'Luer Lock Connector', { process: 'Injection moulding', material: 'PC', dimensions: 'Ø7.5 × 18', tonnage: '80 T', cleanroom: true }, ['ISO 13485'], 3.8, 'pc', 50000, 30, 'IV sets'],
    ['IM-CAP', 'PLS:Medical Plastic Components', 'Tip Protector Cap', { process: 'Injection moulding', material: 'PP', dimensions: 'Ø6 × 12', tonnage: '80 T', cleanroom: true }, ['ISO 13485'], 1.2, 'pc', 100000, 25, 'Syringes and connectors'],
    ['IM-HSG', 'PLS:Plastic Injection Moulded Components', 'Device Housing (2-part)', { process: 'Injection moulding', material: 'ABS', dimensions: '92 × 54 × 22', tonnage: '150 T' }, ['ISO 9001'], 24, 'pc', 10000, 45, 'Medical and electronic devices'],
    ['IM-AUTO', 'PLS:Plastic Injection Moulded Components', 'Automotive Clip & Fastener Set', { process: 'Injection moulding', material: 'Nylon', tonnage: '100 T' }, ['ISO 9001'], 2.6, 'pc', 100000, 30, 'Automotive interiors'],
    ['IM-TOY', 'PLS:Plastic Injection Moulded Components', 'Consumer / Toy Component', { process: 'Injection moulding', material: 'PP', tonnage: '120 T' }, ['ISO 9001'], 6.5, 'pc', 50000, 30, 'Consumer products'],
    ['RM-SEAL', 'PLS:Rubber Moulded Components', 'Silicone Rubber Seal', { process: 'Compression moulding', material: 'Silicone rubber', dimensions: 'Ø22 × 3' }, ['ISO 13485'], 4.2, 'pc', 50000, 35, 'Fluid path sealing'],
    ['RM-GROM', 'PLS:Rubber Moulded Components', 'EPDM Grommet', { process: 'Compression moulding', material: 'EPDM' }, ['ISO 9001'], 3.1, 'pc', 50000, 30, 'Industrial and automotive'],
    ['CC-OVM', 'PLS:Customised Components', 'Overmoulded Grip Component', { process: 'Overmoulding', material: 'PP', tonnage: '120 T' }, ['ISO 9001'], 18, 'pc', 20000, 50, 'Handles and grips'],
    ['CM-ASSY', 'PLS:Contract Manufacturing', 'Moulding + Assembly Contract', { process: 'Assembly', material: 'PC' }, ['ISO 13485'], 46, 'pc', 10000, 60, 'Sub-assemblies'],
    ['NPD-TOOL', 'PLS:New Product Development', 'New Part Development (tooling + T1)', { process: 'Injection moulding' }, ['ISO 13485'], 650000, 'project', 1, 75, 'Customer-specific tools'],
  ];
  const prods = [];
  for (const p of P) {
    const row = await one(`insert into crm.products(family_id, model_code, name, attributes, certifications, base_price, uom, moq, lead_time_days, applications, customisable, sample_available)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
      [fam[p[1]], p[0], p[2], JSON.stringify(p[3]), p[4], p[5], p[6], p[7], p[8], p[9], /CUS|PL-|OEM|NPD|CC-|CM-/.test(p[0]), p[0] !== 'NPD-TOOL']);
    prods.push({ id: row.id, code: p[0], cat: p[1].slice(0, 3), price: p[5], uom: p[6], moq: p[7], attrs: p[3] });
    if (p[3].sizes) for (const s of p[3].sizes) await q(`insert into crm.product_variants(product_id, sku, attributes, price) values ($1,$2,$3,$4)`, [row.id, `${p[0]}-${s}`, JSON.stringify({ size: s }), p[5]]);
    if (p[3].size_mm) for (const s of p[3].size_mm) await q(`insert into crm.product_variants(product_id, sku, attributes, price) values ($1,$2,$3,$4)`, [row.id, `${p[0]}-${s.replace(' ', '')}`, JSON.stringify({ size_mm: s }), p[5]]);
  }
  const prodBy = (c) => prods.filter((p) => p.cat === c);
  log('products');

  // ---------------------------------------------------------------- competitors (fictitious)
  const comps = [];
  for (const [n, c, s, w] of [
    ['GripTex Industries (sample)', 'Malaysia', 'Large capacity, low price', 'Long lead times, weak local support'],
    ['ChemShield Gloves (sample)', 'China', 'Aggressive pricing', 'Inconsistent thickness, limited certifications'],
    ['NordGuard Safety (sample)', 'Germany', 'Strong brand, EU distribution', 'Premium price, high MOQ'],
    ['MediFlex Devices (sample)', 'USA', 'Established OEM relationships', 'High cost base'],
    ['ContiCare Products (sample)', 'Malaysia', 'Broad catheter range', 'Latex-heavy portfolio'],
    ['PolyMould Precision (sample)', 'India', 'Low tooling cost', 'No clean-room moulding'],
    ['SafeHands PPE (sample)', 'India', 'Local distributor network', 'Narrow chemical range'],
    ['Alpine Polymer Works (sample)', 'Thailand', 'Fast tooling', 'No ISO 13485'],
  ]) comps.push((await one(`insert into crm.competitors(name, country, strengths, weaknesses) values ($1,$2,$3,$4) returning id`, [n, c, s, w])).id);

  // ---------------------------------------------------------------- campaigns
  const camps = [];
  const campDefs = [
    ['A+A Düsseldorf — Chemical Glove Showcase', 'International Trade Show', 'GLV', -400, -396, 1800000],
    ['Medica 2025 — Continence Care', 'International Trade Show', 'MED', -380, -377, 2200000],
    ['CHEM-18 Launch — Petrochemical', 'Product Launch', 'GLV', -250, -190, 450000],
    ['LinkedIn ABM — Medical OEMs (EU/US)', 'LinkedIn Campaign', 'MED', -200, -60, 380000],
    ['Distributor Development — GCC', 'Distributor Development', 'GLV', -180, -30, 650000],
    ['Email Nurture — Clean-room Moulding', 'Email Campaign', 'PLS', -150, -20, 120000],
    ['Safety India Expo', 'Exhibition', 'GLV', -70, -67, 900000],
    ['Google Ads — Nitrile Chemical Gloves', 'Digital Marketing', 'GLV', -120, 30, 300000],
  ];
  for (const [n, t, c, s, e, b] of campDefs) camps.push({ id: (await one(`insert into crm.campaigns(name, campaign_type, category_id, start_date, end_date, budget_inr, status, owner_id, is_sample)
      values ($1,$2,$3,$4,$5,$6,$7,(select id from crm.users where email='marketing@cephas.demo'), true) returning id`,
      [n, t, cat[c], iso(d(s)), iso(d(e)), b, e < 0 ? 'Completed' : 'Active'])).id, cat: c, s });

  // ---------------------------------------------------------------- customers (fictitious)
  const geo = [
    ['India', ['Tamil Nadu','Chennai'], 0], ['India', ['Maharashtra','Mumbai'], 0], ['India', ['Gujarat','Vadodara'], 0], ['India', ['Karnataka','Bengaluru'], 0],
    ['India', ['Telangana','Hyderabad'], 0], ['India', ['Delhi','New Delhi'], 0], ['India', ['Gujarat','Ahmedabad'], 0], ['India', ['Tamil Nadu','Coimbatore'], 0],
    ['India', ['Haryana','Gurugram'], 0], ['India', ['West Bengal','Kolkata'], 0],
    ['United States', ['Illinois','Chicago'], 1], ['United States', ['Texas','Houston'], 1], ['United States', ['New Jersey','Newark'], 1],
    ['United Kingdom', ['England','Manchester'], 1], ['Germany', ['NRW','Düsseldorf'], 1], ['Netherlands', ['South Holland','Rotterdam'], 1],
    ['France', ['Île-de-France','Paris'], 1], ['Italy', ['Lombardy','Milan'], 1], ['United Arab Emirates', ['Dubai','Dubai'], 1],
    ['Saudi Arabia', ['Eastern Province','Dammam'], 1], ['Australia', ['Victoria','Melbourne'], 1], ['Singapore', ['Singapore','Singapore'], 1],
    ['South Africa', ['Gauteng','Johannesburg'], 1], ['Kenya', ['Nairobi','Nairobi'], 1], ['Sri Lanka', ['Western','Colombo'], 1], ['Bangladesh', ['Dhaka','Dhaka'], 1],
  ];
  const curFor = (country) => ({ 'United States': 'USD', 'United Kingdom': 'GBP', Germany: 'EUR', Netherlands: 'EUR', France: 'EUR', Italy: 'EUR', 'United Arab Emirates': 'USD', 'Saudi Arabia': 'USD', Australia: 'USD', Singapore: 'USD', 'South Africa': 'USD', Kenya: 'USD', 'Sri Lanka': 'USD', Bangladesh: 'USD' }[country] || 'INR');
  const pre = ['Apex','Vertex','Sapphire','Meridian','Orion','Northstar','Crescent','Evergreen','Summit','Harbour','Pinnacle','Zenith','Nova','Coral','Granite','Silverline','Bluewater','Redwood','Kestrel','Lotus','Indus','Kaveri','Deccan','Coromandel','Sahyadri','Trident','Aurora','Beacon','Cobalt','Falcon','Horizon','Keystone','Lumen','Monarch','Oakridge','Prism','Quantum','Sterling','Vantage','Westfield'];
  const typeProfiles = {
    GLV: [['Distributor', 'Industrial Safety Distribution', 'Safety Supplies'], ['Chemical Industry', 'Chemicals', 'Chemicals'], ['Pharmaceutical Company', 'Pharmaceuticals', 'Pharma'], ['Industrial Customer', 'Oil, Gas & Petroleum', 'Petro Services'], ['Automotive Industry', 'Automotive', 'Auto Components'], ['Electronics Manufacturer', 'Electronics & EV', 'Electronics'], ['Importer', 'PPE Import & Wholesale', 'Trading'], ['Private Label Customer', 'PPE Brand Owner', 'Protective Brands'], ['Dealer', 'Industrial Safety Distribution', 'Safety Mart']],
    MED: [['OEM Customer', 'Medical Devices', 'Medical'], ['Distributor', 'Healthcare Distribution', 'Healthcare Supplies'], ['Hospital / Healthcare Institution', 'Hospitals', 'Hospitals'], ['Private Label Customer', 'Continence Care Brand', 'Care'], ['Contract Manufacturing Customer', 'Medical Devices', 'MedTech'], ['Government / Institutional Buyer', 'Public Health', 'Health Procurement'], ['Importer', 'Medical Import', 'Med Imports']],
    PLS: [['OEM Customer', 'Medical Devices', 'Devices'], ['Contract Manufacturing Customer', 'Medical Devices', 'Life Sciences'], ['Automotive Industry', 'Automotive', 'Autotech'], ['Electronics Manufacturer', 'Electronics', 'Electronics'], ['Industrial Customer', 'Consumer Products', 'Consumer Products']],
  };
  const suffix = (country) => ({ India: ' Pvt Ltd', 'United States': ' Inc', 'United Kingdom': ' Ltd', Germany: ' GmbH', Netherlands: ' B.V.', France: ' SAS', Italy: ' S.r.l.', 'United Arab Emirates': ' LLC', 'Saudi Arabia': ' Co.', Australia: ' Pty Ltd', Singapore: ' Pte Ltd' }[country] || ' Ltd');
  const firstNames = ['Rahul','Meera','Sanjay','Deepa','Ahmed','Sarah','Michael','Laura','Hans','Sophie','Marco','Giulia','Omar','Aisha','James','Emily','Chen','Wei','Thabo','Grace','Ruwan','Nadia','Vikram','Kavya','Ravi','Pooja','Daniel','Anna','Pierre','Claire'];
  const lastNames = ['Sharma','Iyer','Patel','Reddy','Khan','Mitchell','Brown','Schmidt','Müller','Rossi','Bianchi','Al-Farsi','Hassan','Wilson','Taylor','Tan','Lim','Nkosi','Wanjiru','Perera','Rahman','Nair','Gupta','Mehta','Dubois','Martin','Jansen','de Vries'];
  const desig = ['Purchase Manager','Procurement Head','Sourcing Manager','Category Manager','Director – Operations','Quality Manager','Plant Head','Managing Director','Supply Chain Lead','R&D Manager'];
  const customers = [];
  const usedNames = new Set();
  const execW = execs.map((e) => [e, e.perf]);
  for (let i = 0; i < 96; i++) {
    const c = weighted([['GLV', 48], ['MED', 28], ['PLS', 24]]);
    const g = c === 'MED' ? (chance(0.7) ? pick(geo.filter((x) => x[2])) : pick(geo.filter((x) => !x[2]))) : c === 'GLV' ? (chance(0.45) ? pick(geo.filter((x) => x[2])) : pick(geo.filter((x) => !x[2]))) : (chance(0.25) ? pick(geo.filter((x) => x[2])) : pick(geo.filter((x) => !x[2])));
    const prof = pick(typeProfiles[c]);
    let name; do { name = `${pick(pre)} ${prof[2]}${suffix(g[0])}`; } while (usedNames.has(name)); usedNames.add(name);
    const owner = execs[i % 6];
    const tier = weighted([['Strategic', 6], ['Key', 14], ['Growth', 30], ['Standard', 50]]);
    const potential = Math.round(between(20, tier === 'Strategic' ? 900 : tier === 'Key' ? 450 : 200)) * 100000;
    const created = d(startDays - int(30, 400));
    const row = await one(`insert into crm.customers(legal_name, trading_name, customer_type, industry, country, state, city, registered_address, billing_address, shipping_address,
        website, tax_id, currency, payment_terms, credit_days, annual_potential, owner_id, status, key_account_tier, is_sample, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$8,$8,$9,$10,$11,$12,$13,$14,$15,'Prospect',$16,true,$17) returning id, code`,
      [name, name.split(' ').slice(0, 2).join(' '), prof[0], prof[1], g[0], g[1][0], g[1][1], `${int(1, 220)}, ${pick(['Industrial Estate','Business Park','Trade Centre','Commerce Road','Harbour Road'])}, ${g[1][1]}`,
        `https://www.${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 18)}.example`, g[0] === 'India' ? `33AAC${String.fromCharCode(65 + (i % 26))}${String(1000 + i * 7).slice(-4)}${'ABCDEFGHJK'[i % 10]}1Z${i % 9}` : null,
        curFor(g[0]), g[0] === 'India' ? pick(['30 days','45 days','60 days','Advance 30%, balance against dispatch']) : pick(['LC at sight','30% advance, 70% against BL','Net 60','CAD']),
        g[0] === 'India' ? pick([30, 45, 60]) : pick([0, 30, 60]), potential, owner.id, tier, ts(created)]);
    const cust = { id: row.id, name, cat: c, owner, export: g[2] === 1, country: g[0], cur: curFor(g[0]), tier, prof: prof[0], weight: { Strategic: 9, Key: 5, Growth: 2.5, Standard: 1 }[tier], cats: [c], contacts: [] };
    // second category relationship for some customers (unified master, multiple product relationships)
    if (chance(0.22)) cust.cats.push(pick(['GLV', 'MED', 'PLS'].filter((x) => x !== c)));
    for (let k = 0; k < int(1, 3); k++) {
      const fn = pick(firstNames), ln = pick(lastNames);
      const ct = await one(`insert into crm.customer_contacts(customer_id, full_name, designation, email, phone, is_primary) values ($1,$2,$3,$4,$5,$6) returning id`,
        [row.id, `${fn} ${ln}`, pick(desig), `${fn.toLowerCase()}.${ln.toLowerCase().replace(/[^a-z]/g, '')}@${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14)}.example`,
          g[0] === 'India' ? `+91 9${int(100000000, 999999999)}` : `+${int(1, 99)} ${int(200, 999)} ${int(1000000, 9999999)}`, k === 0]);
      cust.contacts.push(ct.id);
    }
    customers.push(cust);
  }
  log('customers');

  const stages = await all(`select id, name, seq, probability, is_won, is_lost, category_id from crm.opportunity_stages order by seq`);
  const stageSet = (c) => { const own = stages.filter((s) => s.category_id === cat[c]); return own.length ? own : stages.filter((s) => !s.category_id); };
  const sources = await all(`select id, name from crm.lead_sources`);
  const srcW = { 'Company Website': 14, 'Product Enquiry Forms': 10, IndiaMART: 12, TradeIndia: 6, LinkedIn: 8, 'Exhibitions and Trade Shows': 9, 'International Trade Fairs': 8, Referrals: 7, 'Existing Customers': 9, Distributors: 6, 'Direct Marketing': 4, 'Email Campaigns': 5, 'Other Sources': 2 };
  const pickSource = (exp) => weighted(sources.map((s) => [s, srcW[s.name] * (exp && ['IndiaMART', 'TradeIndia'].includes(s.name) ? 0.15 : 1) * (!exp && s.name === 'International Trade Fairs' ? 0.2 : 1)]));
  const qtyFor = (p) => p.uom === 'project' ? 1 : Math.round(p.moq * between(1, 12) / 100) * 100 || p.moq;
  const priceFor = (p, cur) => { const inr = p.price * between(0.92, 1.12); const fx = { INR: 1, USD: 86, EUR: 94, GBP: 110 }[cur] || 1; return Math.round((inr / fx) * 10000) / 10000; };

  // ---------------------------------------------------------------- leads (incl. unconverted pipeline at top of funnel)
  const leadStatuses = [['New', 4], ['Assigned', 6], ['Contacted', 10], ['Engaged', 9], ['Qualified', 8], ['Nurturing', 8], ['Disqualified', 10]];
  const leadIds = [];
  for (let i = 0; i < 220; i++) {
    const c = weighted([['GLV', 50], ['MED', 28], ['PLS', 22]]);
    const exp = chance(c === 'MED' ? 0.6 : 0.4);
    const g = pick(geo.filter((x) => x[2] === (exp ? 1 : 0)));
    const prof = pick(typeProfiles[c]);
    let name; do { name = `${pick(pre)} ${pick(['Global','Allied','United','Prime','Royal','Metro','Coastal','Delta','Pacific','Continental'])} ${prof[2]}${suffix(g[0])}`; } while (usedNames.has(name)); usedNames.add(name);
    const age = Math.floor(Math.pow(R(), 1.6) * (-startDays));
    const created = d(-age);
    const st = age < 3 ? weighted([['New', 3], ['Assigned', 5], ['Contacted', 2]]) : weighted(leadStatuses);
    const p = pick(prodBy(c));
    const cur = exp ? 'USD' : 'INR';
    const qty = qtyFor(p); const val = Math.round(qty * p.price * between(0.9, 1.1) / (cur === 'USD' ? 86 : 1));
    const fn = pick(firstNames), ln = pick(lastNames);
    const src = pickSource(exp);
    const camp = camps.find((k) => k.cat === c && Math.abs(k.s + age) < 60 && chance(0.5));
    const owner = weighted(execW);
    const contacted = !['New', 'Assigned'].includes(st);
    const row = await one(`insert into crm.leads(company_name, contact_person, designation, email, mobile, country, state, city, website, customer_type, industry, category_id, product_id,
        interested_products, est_quantity, est_value, currency, source_id, campaign_id, owner_id, priority, expected_close, description, status, disqualify_reason,
        first_contacted_at, last_activity_at, is_sample, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,true,$28) returning id`,
      [name, `${fn} ${ln}`, pick(desig), `${fn.toLowerCase()}@${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14)}.example`, exp ? `+${int(1, 99)} ${int(200, 999)} ${int(1000000, 9999999)}` : `+91 9${int(100000000, 999999999)}`,
        g[0], g[1][0], g[1][1], null, prof[0], prof[1], cat[c], p.id, `${p.code} — ${p.attrs.length || p.attrs.material || ''}`.trim(), qty, val, cur, src.id, camp?.id ?? null, owner.id,
        weighted([['Low', 2], ['Medium', 5], ['High', 3], ['Hot', 1]]), iso(d(-age + int(30, 150))),
        pick(['Requested pricing and datasheet for annual requirement.', 'Looking for an alternate supplier; current vendor has long lead times.', 'Needs samples for trial at plant.', 'Enquiry via website form for export pricing (FOB Chennai).', 'Wants private-label programme with own packaging.', 'Evaluating suppliers for a new production line.']),
        st, st === 'Disqualified' ? pick(['Budget not available', 'Price expectation too low', 'Requirement below MOQ', 'Not a decision maker', 'Duplicate / already a customer contact', 'No response after 5 attempts']) : null,
        contacted ? ts(new Date(created.getTime() + int(2, 40) * 3600000)) : null, contacted ? ts(d(-Math.max(0, age - int(1, Math.max(1, age))))) : null, ts(created)]);
    leadIds.push({ id: row.id, owner, st, created, c });
  }
  log('leads');

  // ---------------------------------------------------------------- opportunities, quotations, samples, orders
  const oppIds = [];
  let poSeq = 4500;
  const addOrder = async ({ cust, c, owner, date, oppId = null, quoteId = null, status, firstLine = null }) => {
    const ps = prodBy(c);
    const nLines = int(1, 3);
    poSeq += int(1, 9);
    const o = await one(`insert into crm.sales_orders(customer_po, customer_id, opportunity_id, quotation_id, category_id, owner_id, order_date, expected_delivery, currency, payment_terms, delivery_terms, status, erp_reference, is_sample, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,true,$14) returning id`,
      [`PO-${cust.country === 'India' ? 'IN' : 'EX'}-${poSeq}`, cust.id, oppId, quoteId, cat[c], owner.id, iso(date), iso(new Date(date.getTime() + int(20, 60) * DAY)), cust.cur,
        cust.country === 'India' ? '45 days' : 'LC at sight', cust.country === 'India' ? 'Ex-works Virudhunagar / Chennai' : pick(['FOB Chennai', 'CIF destination port', 'EXW Chennai SEZ']),
        status, status === 'PO Received' ? null : `ERP-SO-${poSeq}`, ts(date)]);
    for (let k = 0; k < nLines; k++) {
      const p = k === 0 && firstLine ? firstLine.p : pick(ps);
      const scale = Math.sqrt(cust.weight) * between(0.4, 1.3) * owner.perf;
      const qty = k === 0 && firstLine ? firstLine.qty : p.uom === 'project' ? 1 : Math.max(p.moq, Math.round(p.moq * scale * between(0.6, 1.8) / 100) * 100);
      await q(`insert into crm.sales_order_items(order_id, product_id, variant_attrs, quantity, unit_price) values ($1,$2,$3,$4,$5)`,
        [o.id, p.id, JSON.stringify(p.attrs.sizes ? { size: pick(p.attrs.sizes) } : p.attrs.size_mm ? { size_mm: pick(p.attrs.size_mm) } : {}), qty, priceFor(p, cust.cur)]);
    }
    return o.id;
  };
  const orderStatusFor = (daysAgo) => daysAgo > 75 ? weighted([['Closed', 8], ['Delivered', 2]]) : daysAgo > 40 ? weighted([['Delivered', 5], ['Dispatched', 3], ['Closed', 2]]) : daysAgo > 15 ? weighted([['Production Coordination', 3], ['Ready for Dispatch', 2], ['Dispatched', 3]]) : weighted([['PO Received', 3], ['Order Confirmation', 3], ['Production Coordination', 2]]);

  for (let i = 0; i < 230; i++) {
    const cust = weighted(customers.map((c) => [c, c.weight]));
    const c = pick(cust.cats);
    const sset = stageSet(c);
    const age = Math.floor(Math.pow(R(), 1.25) * (-startDays - 10));
    const created = d(-age);
    let stage;
    if (age > 200) stage = weighted([[sset.find((s) => s.is_won), 5], [sset.find((s) => s.is_lost), 3], [sset[int(0, sset.length - 3)], 0.6]]);
    else if (age > 60) stage = weighted([[sset.find((s) => s.is_won), 4], [sset.find((s) => s.is_lost), 2], ...sset.filter((s) => !s.is_won && !s.is_lost).map((s) => [s, 0.6])]);
    else stage = weighted([[sset.find((s) => s.is_won), 1], [sset.find((s) => s.is_lost), 0.6], ...sset.filter((s) => !s.is_won && !s.is_lost).map((s, k) => [s, 1.4 - k * 0.1])]);
    const p = pick(prodBy(c));
    const owner = chance(0.85) ? cust.owner : weighted(execW);
    const qty = p.uom === 'project' ? 1 : Math.max(p.moq, Math.round(p.moq * Math.sqrt(cust.weight) * between(1, 3.5) / 100) * 100);
    const closedDays = stage.is_won || stage.is_lost ? Math.max(0, age - int(20, Math.min(160, Math.max(21, age)))) : null;
    const expected = stage.is_won || stage.is_lost ? d(-closedDays) : d(weighted([[int(-25, -1), 2], [int(0, 30), 5], [int(31, 60), 4], [int(61, 150), 3]]));
    const highVal = qty * p.price > 2500000;
    const o = await one(`insert into crm.opportunities(title, customer_id, contact_id, category_id, product_id, requirement, quantity, unit_price, currency, expected_close, stage_id, owner_id,
         next_action, next_action_date, loss_reason, win_reason, stage_changed_at, last_activity_at, closed_at, is_sample, created_at, campaign_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,true,$20,$21) returning id`,
      [`${p.code} ${pick(['annual contract', 'trial order', 'programme', 'tender', 'replacement supply', 'new line requirement'])}`, cust.id, cust.contacts[0], cat[c], p.id,
        pick(['Annual requirement split across quarterly call-offs.', 'Customer wants consistent thickness and chemical permeation data.', 'Private-label packaging with customer artwork.', 'Needs clean-room moulded parts with PPAP documentation.', 'Replacing current supplier due to quality issues.', 'Tender with technical qualification first.']),
        qty, priceFor(p, cust.cur), cust.cur, iso(expected), stage.id, owner.id,
        stage.is_won || stage.is_lost ? null : pick(['Share revised price sheet', 'Follow up on sample feedback', 'Arrange plant visit', 'Send technical datasheet', 'Negotiate payment terms', 'Confirm PO timeline']),
        stage.is_won || stage.is_lost ? null : iso(d(int(-12, 14))),
        stage.is_lost ? pick(['Price — competitor cheaper', 'Lead time too long', 'Sample rejected — fit/feel', 'Project cancelled by customer', 'Lost to incumbent supplier', 'Certification not accepted']) : null,
        stage.is_won ? pick(['Better chemical resistance data', 'Faster lead time', 'Price competitive', 'Strong sample approval', 'Existing relationship']) : null,
        ts(stage.is_won || stage.is_lost ? d(-closedDays) : d(-Math.min(age, int(0, 45)))), ts(d(-Math.min(age, int(0, highVal ? 40 : 25)))),
        stage.is_won || stage.is_lost ? ts(d(-closedDays)) : null, ts(created), chance(0.15) ? pick(camps.filter((k) => k.cat === c) .concat([{ id: null }])).id : null]);
    // collaborative selling with a credit split (rule 8)
    if (chance(0.16)) {
      const co = pick(execs.filter((e) => e.id !== owner.id));
      const share = pick([20, 30, 40, 50]);
      await q(`select crm.set_opportunity_credits($1, $2)`, [o.id, JSON.stringify([{ user_id: owner.id, share_pct: 100 - share }, { user_id: co.id, share_pct: share, role: pick(['Co-seller', 'Technical support', 'Key account']) }])]);
    }
    if (chance(0.3)) await q(`insert into crm.opportunity_competitors(opportunity_id, competitor_id, competitor_product, competitor_price, price_currency, is_existing_supplier, customer_preference_reason, our_advantage)
        values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing`, [o.id, pick(comps), `${p.code}-equivalent`, priceFor(p, cust.cur) * between(0.85, 1.1), cust.cur, chance(0.4),
        pick(['Lower unit price', 'Existing approved vendor', 'Shorter lead time', 'Brand familiarity']), pick(['Better chemical permeation results', 'Flexible MOQ and private label', 'ISO 13485 + USFDA registration', 'In-house tooling and clean-room moulding', 'Faster samples'])]);
    oppIds.push({ id: o.id, cust, c, stage, owner, age, created, p, qty });

    // samples for opportunities that reached the sample stages
    const sampleStage = stage.seq >= (c === 'PLS' ? 4 : 5) || stage.is_won || (stage.is_lost && chance(0.4));
    if (sampleStage && p.code !== 'NPD-TOOL' && chance(0.7)) {
      const reqAt = new Date(created.getTime() + int(5, 30) * DAY);
      const daysSince = Math.round((T0 - reqAt) / DAY);
      const sst = stage.is_won ? 'Approved' : stage.is_lost ? weighted([['Rejected', 3], ['Approved', 1]]) : daysSince < 4 ? weighted([['Requested', 2], ['Internal Review', 2]]) : daysSince < 12 ? weighted([['Preparation', 2], ['Dispatched', 3]]) : weighted([['Received', 2], ['Evaluation Pending', 4], ['Approved', 2]]);
      const disp = ['Dispatched', 'Received', 'Evaluation Pending', 'Approved', 'Rejected'].includes(sst) ? new Date(reqAt.getTime() + int(3, 9) * DAY) : null;
      await q(`insert into crm.samples(customer_id, opportunity_id, product_id, specification, quantity, status, requested_at, dispatch_date, courier, tracking_number, received_date, expected_feedback_date, evaluation_result, customer_comments, owner_id, is_sample, created_at)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,true,$16)`,
        [cust.id, o.id, p.id, Object.entries(p.attrs).filter(([k]) => !['packaging', 'standards', 'regulatory'].includes(k)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('/') : v}`).join('; '),
          p.uom === 'pc' ? int(2, 20) * 50 : int(2, 12) * 12, sst, iso(reqAt), disp ? iso(disp) : null, disp ? (cust.country === 'India' ? pick(['Blue Dart', 'DTDC', 'Professional Couriers']) : pick(['DHL Express', 'FedEx International', 'UPS'])) : null,
          disp ? `${pick(['BD', 'DH', 'FX', 'UP'])}${int(10000000, 99999999)}` : null, disp && sst !== 'Dispatched' ? iso(new Date(disp.getTime() + int(2, 8) * DAY)) : null,
          disp ? iso(new Date(disp.getTime() + int(12, 24) * DAY)) : null,
          sst === 'Approved' ? pick(['Passed plant trial', 'Approved — fit and grip good', 'Approved after permeation test', 'PPAP approved']) : sst === 'Rejected' ? pick(['Rejected — cuff length too short for application', 'Rejected — dimensional deviation', 'Rejected — customer chose incumbent']) : null,
          sst === 'Approved' || sst === 'Rejected' ? pick(['Shared detailed trial report.', 'Feedback via e-mail from QA team.', 'Discussed in review call.']) : null, owner.id, ts(reqAt)]);
    }

    // quotations for deals that reached negotiation / quotation stages
    const quoteStage = stage.is_won || stage.is_lost || stage.probability >= 60;
    let quoteId = null;
    if (quoteStage && chance(0.85)) {
      const qd = new Date(Math.min(T0.getTime(), created.getTime() + int(20, 60) * DAY));
      const qAge = Math.round((T0 - qd) / DAY);
      const qst = stage.is_won ? 'Accepted' : stage.is_lost ? weighted([['Rejected', 3], ['Expired', 1]]) : weighted([['Sent', 4], ['Negotiation', 3], ['Approval Pending', qAge < 10 ? 2 : 0.3], ['Draft', qAge < 5 ? 1 : 0.1]]);
      const disc = qst === 'Approval Pending' ? pick([9, 10, 12]) : pick([0, 0, 2, 3, 5]);
      const qr = await one(`insert into crm.quotations(customer_id, contact_id, opportunity_id, category_id, owner_id, currency, quote_date, valid_until, status, discount_pct, tax_pct, freight, packaging,
            payment_terms, delivery_terms, incoterms, lead_time, special_conditions, rejection_reason, approved_by, approved_at, sent_at, is_sample, created_at)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,true,$23) returning id`,
        [cust.id, cust.contacts[0], o.id, cat[c], owner.id, cust.cur, iso(qd), iso(new Date(qd.getTime() + 30 * DAY)), qst, disc, cust.country === 'India' ? 18 : 0,
          cust.country === 'India' ? 0 : Math.round(between(400, 1800)), Math.round(between(0, 300)), cust.country === 'India' ? '45 days from invoice' : 'LC at sight',
          cust.country === 'India' ? 'Door delivery' : 'Sea freight', cust.country === 'India' ? null : pick(['FOB', 'CIF', 'EXW']), `${p.uom === 'project' ? 10 : int(3, 7)} weeks from PO`,
          p.code === 'NPD-TOOL' ? 'Tooling cost amortisable over first 500k parts.' : 'Prices valid for the quoted quantity; artwork approval before production.',
          qst === 'Rejected' ? pick(['Price higher than competitor', 'Lead time not acceptable', 'Project put on hold']) : null,
          ['Sent', 'Negotiation', 'Accepted', 'Rejected', 'Expired'].includes(qst) && disc > 7.5 ? mgr : null, ['Sent', 'Negotiation', 'Accepted', 'Rejected', 'Expired'].includes(qst) && disc > 7.5 ? ts(qd) : null,
          ['Sent', 'Negotiation', 'Accepted', 'Rejected', 'Expired'].includes(qst) ? ts(qd) : null, ts(qd)]);
      quoteId = qr.id;
      const lines = [p, ...(chance(0.35) ? [pick(prodBy(c))] : [])];
      for (const [k, lp] of lines.entries()) {
        await q(`insert into crm.quotation_items(quotation_id, line_no, product_id, description, specification, quantity, uom, unit_price, discount_pct) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [qr.id, k + 1, lp.id, (await one(`select name from crm.products where id=$1`, [lp.id])).name, Object.entries(lp.attrs).slice(0, 4).map(([a, v]) => `${a}: ${Array.isArray(v) ? v.join('/') : v}`).join('; '),
            k === 0 ? qty : Math.max(lp.moq, Math.round(qty / 3)), lp.uom, priceFor(lp, cust.cur), 0]);
      }
    }

    if (stage.is_won) {
      await addOrder({ cust, c, owner, date: d(-closedDays), oppId: o.id, quoteId, status: orderStatusFor(closedDays), firstLine: { p, qty } });
    }
  }
  // About a third of opportunities started life as a marketing lead that was converted
  // (gives lead-to-order conversion and lead-source revenue something real to measure)
  for (const op of oppIds) {
    if (!chance(0.38) || op.age < 3) continue;
    const created = new Date(op.created.getTime() - int(4, 35) * DAY);
    const src = pickSource(op.cust.export);
    const fn = pick(firstNames), ln = pick(lastNames);
    const lr = await one(`insert into crm.leads(company_name, contact_person, designation, country, customer_type, category_id, product_id, est_quantity, est_value, currency, source_id, owner_id,
        priority, status, score, customer_id, opportunity_id, first_contacted_at, last_activity_at, converted_at, is_sample, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'Converted',$14,$15,$16,$17,$18,$19,true,$20) returning id`,
      [op.cust.name, `${fn} ${ln}`, pick(desig), op.cust.country, op.cust.prof, cat[op.c], op.p.id, op.qty, Math.round(op.qty * op.p.price), 'INR', src.id, op.owner.id,
        weighted([['Medium', 3], ['High', 3], ['Hot', 1]]), int(55, 95), op.cust.id, op.id, ts(new Date(created.getTime() + int(2, 30) * 3600000)), ts(op.created), ts(op.created), ts(created)]);
    await q(`update crm.opportunities set lead_id = $1 where id = $2`, [lr.id, op.id]);
  }
  log('opportunities');

  // ---------------------------------------------------------------- repeat business (orders without a new opportunity)
  const active = customers.filter((c) => c.tier !== 'Standard' || chance(0.35));
  for (let day = startDays; day <= 0; day += 1) {
    const dt = d(day);
    const month = dt.getUTCMonth();
    const season = 1 + 0.18 * Math.sin(((month - 1) / 12) * 2 * Math.PI) + (month === 2 ? 0.25 : 0);   // March year-end push
    const growth = 1 + 0.2 * ((day - startDays) / -startDays);
    const nOrders = R() < 1.1 * season * growth ? (R() < 0.3 ? 2 : 1) : 0;
    for (let k = 0; k < nOrders; k++) {
      const cust = weighted(active.map((c) => [c, c.weight * (c.export ? 1.1 : 1)]));
      const c = pick(cust.cats);
      if (day > -150 && cust.tier === 'Growth' && cust.id.charCodeAt(0) % 5 === 0) continue;   // some customers go quiet => dormant / declining
      await addOrder({ cust, c, owner: cust.owner, date: dt, status: orderStatusFor(-day) });
    }
  }
  if (chance(1)) await q(`update crm.sales_orders set status = 'Cancelled' where id in (select id from crm.sales_orders order by md5(id::text) limit 4)`);
  log('orders');

  // ---------------------------------------------------------------- activities and follow-ups
  const actTypes = ['Phone Call', 'Email', 'WhatsApp', 'Customer Visit', 'Online Meeting', 'Product Presentation', 'Technical Discussion', 'Sample Follow-up', 'Quotation Follow-up', 'Negotiation', 'Exhibition Meeting'];
  const subjects = {
    'Phone Call': ['Intro call — requirement discovery', 'Price discussion call', 'Call to confirm PO timeline'], Email: ['Sent datasheet and certificates', 'Shared revised quotation', 'Sent compliance documents'],
    WhatsApp: ['Shared product photos on WhatsApp', 'Quick check on dispatch'], 'Customer Visit': ['Plant visit — usage trial', 'Visit to purchase department'], 'Online Meeting': ['Teams meeting with QA', 'Video call with procurement'],
    'Product Presentation': ['Presented CHEM range', 'Catheter range presentation', 'Moulding capability deck'], 'Technical Discussion': ['Permeation data review', 'DFM review of drawing', 'Biocompatibility documentation'],
    'Sample Follow-up': ['Follow up on sample evaluation'], 'Quotation Follow-up': ['Follow up on quotation'], Negotiation: ['Commercial negotiation'], 'Exhibition Meeting': ['Met at trade show booth'],
  };
  const outcomes = ['Positive — customer keen to proceed', 'Asked for revised price', 'Needs internal approval', 'Requested additional samples', 'Will revert next week', 'Shared requirement for next quarter'];
  const actRows = [];
  const addAct = (owner, links, due, done) => {
    const t = pick(actTypes);
    actRows.push([t, pick(subjects[t]), done ? pick(['Discussed requirement and next steps.', 'Customer shared annual forecast.', 'Clarified packaging and labelling.', 'Reviewed sample performance.']) : null,
      ts(due), done ? ts(new Date(due.getTime() + int(0, 3) * 3600000)) : null, done ? pick(outcomes) : null, done ? pick(['Send revised quote', 'Arrange sample', 'Schedule plant visit', 'Await PO', null]) : null,
      owner.id, links.lead ?? null, links.cust ?? null, links.opp ?? null]);
  };
  for (const o of oppIds) {
    const n = o.stage.is_won || o.stage.is_lost ? int(2, 4) : int(2, 6);
    for (let k = 0; k < n; k++) {
      const due = d(-int(0, Math.max(1, o.age)) + (R() < 0.04 ? 0 : 0));
      addAct(o.owner, { cust: o.cust.id, opp: o.id }, new Date(due.getTime() + int(9, 17) * 3600000), true);
    }
    if (!o.stage.is_won && !o.stage.is_lost) {
      // pending follow-ups: some overdue, some today, most upcoming; poorer compliance for some executives
      const overdueBias = o.owner.perf < 0.9 ? 0.45 : 0.18;
      const when = R() < overdueBias ? -int(1, 12) : R() < 0.25 ? 0 : int(1, 14);
      addAct(o.owner, { cust: o.cust.id, opp: o.id }, new Date(d(when).getTime() + int(9, 17) * 3600000 + int(0, 3) * 900000), false);
    }
  }
  for (const l of leadIds) {
    if (!['New', 'Assigned'].includes(l.st)) addAct(l.owner, { lead: l.id }, new Date(l.created.getTime() + int(1, 5) * DAY + 11 * 3600000), true);
    if (!['Disqualified'].includes(l.st) && chance(0.55)) addAct(l.owner, { lead: l.id }, new Date(d(R() < 0.25 ? -int(1, 9) : int(0, 10)).getTime() + int(9, 17) * 3600000), false);
  }
  for (const c of customers) for (let k = 0; k < int(0, 3); k++) addAct(c.owner, { cust: c.id }, new Date(d(-int(1, 300)).getTime() + 10 * 3600000), true);
  for (let i = 0; i < actRows.length; i += 200) {
    const chunk = actRows.slice(i, i + 200);
    const vals = chunk.map((_, j) => `(${Array.from({ length: 11 }, (_, k) => `$${j * 11 + k + 1}`).join(',')}, true)`).join(',');
    await q(`insert into crm.activities(activity_type, subject, notes, due_at, completed_at, outcome, next_action, owner_id, lead_id, customer_id, opportunity_id, is_sample) values ${vals}`, chunk.flat());
  }
  log('activities');

  // ---------------------------------------------------------------- targets: monthly per executive x category (MD-set)
  const catMix = { GLV: 0.5, MED: 0.3, PLS: 0.2 };
  const actual = await all(`select c.user_id, pc.code, sum(o.total_inr * c.share_pct / 100) as amt from crm.sales_orders o join crm.order_credits c on c.order_id = o.id
     join crm.product_categories pc on pc.id = o.category_id where o.status <> 'Cancelled' group by 1, 2`);
  const months = Math.round((-startDays) / 30.4) + 1;
  const rows = [];
  for (const e of execs) {
    for (const code of ['GLV', 'MED', 'PLS']) {
      const a = Number(actual.find((r) => r.user_id === e.id && r.code === code)?.amt || 0);
      const base = Math.max(a / months, 300000 * catMix[code]) / Math.sqrt(e.perf) * 1.04;   // stretch targets, weaker performers under target
      const fyMonths = 24;
      for (let m = 0; m < fyMonths; m++) {
        const ms = new Date(prevFY); ms.setUTCMonth(prevFY.getUTCMonth() + m);
        const seasonal = [0.85, 0.9, 0.95, 1, 1, 1.05, 1.0, 1.05, 1.0, 1.0, 1.05, 1.25][m % 12];
        rows.push({ user_id: e.id, category_id: cat[code], month_start: iso(ms), amount_inr: Math.round(base * seasonal * (m >= 12 ? 1.12 : 1) / 10000) * 10000 });
      }
    }
  }
  await db.exec(`set app.user_id = '${md}'`);
  await q(`select crm.save_targets($1, $2)`, [JSON.stringify(rows), 'Annual operating plan (sample data)']);
  // a visible revision in the audit history
  const rev = rows.filter((r) => r.user_id === execs[3].id && r.month_start >= iso(new Date(fyStart(T0))));
  await q(`select crm.save_targets($1, $2)`, [JSON.stringify(rev.map((r) => ({ ...r, amount_inr: Math.round(r.amount_inr * 0.9 / 10000) * 10000 }))), 'Mid-year revision: territory change (sample data)']);
  await db.exec(`reset app.user_id`);
  log('targets');

  // ---------------------------------------------------------------- notifications so the bell is meaningful
  for (const e of execs) {
    await q(`insert into crm.notifications(user_id, kind, title, body, entity, created_at)
             values ($1,'followup','Follow-ups due today','You have follow-ups scheduled for today','activity', now()),
                    ($1,'target','Target milestone','You crossed 50% of this quarter''s target','target', now() - interval '2 days')`, [e.id]);
  }
  await q(`insert into crm.notifications(user_id, kind, title, body, entity) select id, 'approval', 'Quotations awaiting approval', 'Review quotations in Approval Pending', 'quotation' from crm.users where role_code in ('sales_manager','md')`);

  // ---------------------------------------------------------------- complaints and feedback
  const fb = [['Complaint', 'Pinholes found in one carton lot', 'High'], ['Complaint', 'Late dispatch against committed date', 'Medium'], ['Feedback', 'Requested thicker cuff option', 'Low'],
    ['Compliment', 'Excellent sample turnaround', 'Low'], ['Complaint', 'Label mismatch on export pallet', 'Medium'], ['Feedback', 'Asked for EU-language IFU', 'Low']]
  for (const c of customers.filter(() => chance(0.22))) {
    const [k, s, sev] = pick(fb); const created = d(-int(5, 300)); const resolved = chance(0.65)
    await q(`insert into crm.customer_feedback(customer_id, category_id, kind, subject, severity, status, owner_id, is_sample, created_at, resolved_at, details) values ($1,$2,$3,$4,$5,$6,$7,true,$8,$9,$10)`,
      [c.id, cat[c.cat], k, s, sev, resolved ? 'Resolved' : pick(['Open', 'In progress']), c.owner.id, ts(created), resolved ? ts(new Date(created.getTime() + int(2, 20) * DAY)) : null, 'Logged by account owner. Sample record.'])
  }
  // ---------------------------------------------------------------- dormant customers: mark by recency
  await q(`update crm.customers c set status = 'Dormant' where status = 'Active' and not exists (select 1 from crm.sales_orders o where o.customer_id = c.id and o.order_date > current_date - 120)`);
  await q(`update crm.customer_category_relationships r set status = 'Dormant' where status = 'Active' and last_order_at < current_date - 120`);
  await db.exec(`reset app.seeding`);
  await db.exec(`insert into crm.app_settings(key, value, description) values ('sample_data_loaded', to_jsonb(now()::text), 'Sample data generated for demonstration') on conflict (key) do update set value = excluded.value`);
  log('done');
}
