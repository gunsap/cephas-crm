import { q } from '../db/client'
import { useApp, useQuery } from '../lib/app'
import { DataTable, PageHeader, type Column } from '../components/ui'
import { Star } from 'lucide-react'

export default function Contacts() {
  const { go, scopeCategories } = useApp()
  const d = useQuery(() => q(`select ct.id, ct.full_name, ct.designation, ct.email, ct.phone, ct.is_primary, c.id as customer_id, c.legal_name, c.code, c.country, c.customer_type
    from crm.customer_contacts ct join crm.customers c on c.id = ct.customer_id
    where ($1::uuid[] is null or exists (select 1 from crm.customer_category_relationships r where r.customer_id = c.id and r.category_id = any($1)))
    order by ct.full_name`, [scopeCategories]), [scopeCategories])
  const cols: Column<any>[] = [
    { key: 'full_name', label: 'Name', render: (r) => <span className="font-bold ink inline-flex items-center gap-1.5">{r.full_name}{r.is_primary && <Star size={12} className="text-amber-500 fill-amber-500" />}</span> },
    { key: 'designation', label: 'Designation' },
    { key: 'legal_name', label: 'Account', render: (r) => <div><div className="ink font-semibold">{r.legal_name}</div><div className="text-[12px] muted">{r.code} · {r.customer_type}</div></div> },
    { key: 'email', label: 'E-mail', hideBelow: 'md' },
    { key: 'phone', label: 'Phone', hideBelow: 'lg' },
    { key: 'country', label: 'Country', hideBelow: 'lg' },
  ]
  return <>
    <PageHeader title="Contacts" subtitle="People at every account. Open a contact to see the full customer profile." />
    <DataTable columns={cols} rows={d.data} loading={d.loading} error={d.error} exportName="Contacts" onRow={(r) => go({ page: 'account', id: r.customer_id })} />
  </>
}
