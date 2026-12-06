import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { initDb, persistent, resetDatabase, setSessionUser, sys } from './db/client'
import { AppProvider, store, type User } from './lib/app'
import Login from './pages/Login'
import Shell from './Shell'

function Boot() {
  const [phase, setPhase] = useState<{ msg: string; pct: number; error?: string }>({ msg: 'Starting', pct: 2 })
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<{ user: User; perms: string[] } | null>(null)

  useEffect(() => {
    if (store.get('crm.theme') === 'dark') document.documentElement.classList.add('dark')
    initDb((msg, pct) => setPhase({ msg, pct }))
      .then(async () => {
        const tok = store.get('crm.session')
        if (tok) { const s = await resolve(tok).catch(() => null); if (s) { setSessionUser(s.user.id); setSession(s) } }
        setReady(true)
      })
      .catch((e) => setPhase({ msg: 'The database could not start', pct: 100, error: e?.message || String(e) }))
  }, [])

  if (!ready) return <Splash {...phase} />
  if (!session) return <Login onLogin={async (tok) => { store.set('crm.session', tok); const s = await resolve(tok); setSessionUser(s!.user.id); setSession(s) }} persistent={persistent} />
  return (
    <AppProvider key={session.user.id} user={session.user} perms={session.perms}
      onLogout={async () => { const t = store.get('crm.session'); if (t) await sys(`delete from crm.sessions where token = $1`, [t]).catch(() => {}); store.set('crm.session', ''); setSessionUser(null); setSession(null) }}>
      <Shell />
    </AppProvider>
  )
}

async function resolve(token: string) {
  if (!/^[0-9a-f-]{36}$/.test(token)) return null
  const rows = await sys<User & { perms: string[] }>(`
    select u.id, u.full_name, u.email, u.title, u.role_code, r.name as role_name, u.avatar_color, u.manager_id,
           array(select permission_code from crm.role_permissions rp where rp.role_code = u.role_code) as perms
      from crm.users u join crm.roles r on r.code = u.role_code where u.id = crm.resolve_session($1)`, [token])
  if (!rows[0]) return null
  const { perms, ...user } = rows[0]
  return { user, perms }
}

function Splash({ msg, pct, error }: { msg: string; pct: number; error?: string }) {
  return (
    <div className="min-h-full grid place-items-center bg-[color:var(--color-brand-950)] text-white p-6">
      <div className="w-full max-w-sm text-center">
        <Logo />
        <div className="mt-8 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-[color:var(--color-mint)] transition-all duration-500" style={{ width: `${pct}%` }} /></div>
        <div className="mt-3 text-[13px] text-white/70">{msg}…</div>
        {pct < 40 && !error && <div className="mt-1 text-[12px] text-white/45">First start prepares the database in your browser; later visits open instantly.</div>}
        {error && <div className="mt-4 rounded-lg bg-red-500/15 p-3 text-[13px] text-red-200">{error}
          <button className="mt-3 block mx-auto rounded-lg bg-white/10 hover:bg-white/20 px-4 py-2 font-semibold text-white" onClick={async () => { try { await resetDatabase(() => {}) } catch { /* ignore */ } location.reload() }}>Reset the demo data and reload</button></div>}
      </div>
    </div>
  )
}

export function Logo({ size = 40, light = true }: { size?: number; light?: boolean }) {
  return (
    <div className="inline-flex items-center gap-3">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill={light ? '#0e6f81' : '#0b5563'} /><path d="M21.5 11.2a7 7 0 1 0 0 9.6" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" /><circle cx="22.5" cy="16" r="2" fill="#5eead4" /></svg>
      <div className="text-left leading-tight"><div className={`font-extrabold tracking-[-0.01em] ${light ? 'text-white' : 'ink'}`} style={{ fontSize: size * 0.45 }}>Cephas Group</div><div className={`${light ? 'text-white/60' : 'muted'} font-semibold`} style={{ fontSize: size * 0.28 }}>Sales CRM</div></div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boot /></StrictMode>)
