import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { initDb, persistent, REMOTE, resetDatabase, restoreSession, signOut, type Session } from './db/client'
import { AppProvider, store } from './lib/app'
import Login from './pages/Login'
import Shell from './Shell'

function Boot() {
  const [phase, setPhase] = useState<{ msg: string; pct: number; error?: string }>({ msg: 'Starting', pct: 2 })
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)

  useEffect(() => {
    if (store.get('crm.theme') === 'dark') document.documentElement.classList.add('dark')
    initDb((msg, pct) => setPhase({ msg, pct }))
      .then(async () => {
        setSession(await restoreSession())
        setReady(true)
      })
      .catch((e) => setPhase({ msg: 'The database could not start', pct: 100, error: e?.message || String(e) }))
  }, [])
  // the server ended the session (expired, signed out elsewhere or deactivated)
  useEffect(() => { const off = () => { signOut().finally(() => setSession(null)) }; addEventListener('crm-signed-out', off); return () => removeEventListener('crm-signed-out', off) }, [])

  if (!ready) return <Splash {...phase} />
  if (!session) return <Login onLogin={setSession} persistent={persistent} />
  return (
    <AppProvider key={session.user.id} user={session.user} perms={session.perms}
      onLogout={async () => { await signOut(); setSession(null) }}>
      <Shell />
    </AppProvider>
  )
}

function Splash({ msg, pct, error }: { msg: string; pct: number; error?: string }) {
  return (
    <div className="min-h-full grid place-items-center bg-[color:var(--color-brand-950)] text-white p-6">
      <div className="w-full max-w-sm text-center">
        <Logo />
        <div className="mt-8 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-[color:var(--color-mint)] transition-all duration-500" style={{ width: `${pct}%` }} /></div>
        <div className="mt-3 text-[13px] text-white/70">{msg}…</div>
        {pct < 40 && !error && !REMOTE && <div className="mt-1 text-[12px] text-white/45">First start prepares the database in your browser; later visits open instantly.</div>}
        {error && <div className="mt-4 rounded-lg bg-red-500/15 p-3 text-[13px] text-red-200">{error}
          {!REMOTE && <button className="mt-3 block mx-auto rounded-lg bg-white/10 hover:bg-white/20 px-4 py-2 font-semibold text-white" onClick={async () => { try { await resetDatabase(() => {}) } catch { /* ignore */ } location.reload() }}>Reset the demo data and reload</button>}</div>}
      </div>
    </div>
  )
}

export function Logo({ size = 40, light = true }: { size?: number; light?: boolean }) {
  return (
    <div className="inline-flex items-center gap-3">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill={light ? '#c9561f' : '#b8481a'} /><path d="M21.5 11.2a7 7 0 1 0 0 9.6" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" /><circle cx="22.5" cy="16" r="2" fill="#f8e3d6" /></svg>
      <div className="text-left leading-tight"><div className={`font-extrabold tracking-[-0.01em] ${light ? 'text-white' : 'ink'}`} style={{ fontSize: size * 0.45 }}>Cephas Group</div><div className={`${light ? 'text-white/60' : 'muted'} font-semibold`} style={{ fontSize: size * 0.28 }}>Sales CRM</div></div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boot /></StrictMode>)
