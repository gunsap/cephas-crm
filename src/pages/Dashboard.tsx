import { useApp } from '../lib/app'
import MDDashboard from './MDDashboard'
import ExecDashboard from './ExecDashboard'
import Overview from './Overview'

export default function Dashboard() {
  const { user, can } = useApp()
  if (can('dashboard.md')) return <MDDashboard />
  if (user.role_code === 'sales_exec') return <ExecDashboard userId={user.id} />
  return <Overview />
}
