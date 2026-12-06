import { useState } from 'react'
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react'
import { MODE, signIn, type Session } from '../db/client'
import { Logo } from '../main'

const DEMO = [
  { email: 'md@cephas.demo', name: 'Immanuel Thangaiah', role: 'Managing Director' },
  { email: 'salesmanager@cephas.demo', name: 'Suresh Natarajan', role: 'Sales Manager' },
  { email: 'exec1@cephas.demo', name: 'Priya Raman', role: 'Sales Executive 1' },
  { email: 'exec4@cephas.demo', name: 'Vignesh Kumar', role: 'Sales Executive 4' },
  { email: 'marketing@cephas.demo', name: 'Divya Krishnan', role: 'Marketing Executive' },
  { email: 'crmadmin@cephas.demo', name: 'Lakshmi Venkat', role: 'CRM Administrator' },
]

// On a shared (Supabase) database the demo shortcuts are hidden unless VITE_SHOW_DEMO_LOGINS=true
const SHOW_DEMO = MODE !== 'supabase' || import.meta.env.VITE_SHOW_DEMO_LOGINS === 'true'
const DEMO_PW = MODE === 'supabase' ? '' : 'Cephas@2026'

export default function Login({ onLogin, persistent }: { onLogin: (s: Session) => void; persistent: boolean }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e?: React.FormEvent, em = email, pw = password) => {
    e?.preventDefault()
    if (!em.trim() || !pw) { setError('Enter your e-mail and password.'); return }
    setBusy(true); setError(null)
    try {
      onLogin(await signIn(em, pw))
    } catch (err: any) { setError(err?.message?.replace(/^.*?:\s/, '') || 'Sign-in failed'); setBusy(false) }
  }

  return (
    <div className="min-h-full grid lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative overflow-hidden bg-[color:var(--color-brand-950)] text-white p-8 lg:p-14 flex flex-col justify-between min-h-[260px]">
        <svg className="absolute inset-0 w-full h-full opacity-[.13]" aria-hidden="true">
          <defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#5eead4" strokeWidth=".6" /></pattern></defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>
        <div className="absolute -right-24 -bottom-24 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,#12899f_0%,transparent_65%)] opacity-60" />
        <div className="relative"><Logo size={44} /></div>
        <div className="relative max-w-lg mt-10 lg:mt-0">
          <h1 className="text-[34px] lg:text-[44px] leading-[1.05] font-extrabold tracking-[-0.025em] text-balance">From first enquiry to repeat order, one view of the whole group.</h1>
          <p className="mt-4 text-white/70 text-[15px] max-w-md">Industrial safety gloves, medical devices and medical plastics: leads, samples, quotations, orders and targets for every executive, in one CRM.</p>
          <div className="mt-8 grid grid-cols-3 gap-3 max-w-md">
            {[['Gloves', '#3fb0c2'], ['Medical Devices', '#a78bfa'], ['Medical Plastics', '#fb923c']].map(([n, c]) => (
              <div key={n} className="rounded-xl bg-white/[.06] ring-1 ring-white/10 px-3 py-2.5"><span className="block h-1 w-6 rounded-full mb-2" style={{ background: c }} /><span className="text-[12.5px] font-semibold text-white/85">{n}</span></div>
            ))}
          </div>
        </div>
        <div className="relative text-[12px] text-white/45 mt-8">Cephas Medical Pvt Ltd · Cephas Safe Tech</div>
      </aside>

      <main className="flex items-center justify-center p-6 lg:p-12 surface">
        <div className="w-full max-w-[400px]">
          <h2 className="text-[24px] font-extrabold ink tracking-[-0.02em]">Sign in</h2>
          <p className="muted mt-1">Use your CRM account.</p>
          <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
            <label className="block"><span className="label">Work e-mail</span>
              <input className="input !h-11" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></label>
            <label className="block"><span className="label">Password</span>
              <div className="relative">
                <input className="input !h-11 pr-11" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 btn btn-ghost btn-sm !px-2" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </div></label>
            {error && <div role="alert" className="rounded-lg bg-red-50 text-red-700 text-[13px] px-3 py-2 dark:bg-red-500/10 dark:text-red-300">{error}</div>}
            <button className="btn btn-primary w-full !h-11 text-[14px]" disabled={busy}><Lock size={15} />{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>

          {SHOW_DEMO && <div className="mt-8 rounded-2xl border bd p-4 surface-2">
            <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-bold ink">Demo accounts</span><span className="chip bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">Sample data</span></div>
            <p className="text-[12px] muted mt-1">{DEMO_PW ? <>Password for every demo account: <b className="ink">{DEMO_PW}</b>. </> : 'Pick an account, then enter its password. '}Each role sees only what its permissions allow.</p>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {DEMO.map((d) => (
                <button key={d.email} type="button" disabled={busy} onClick={() => { setEmail(d.email); if (DEMO_PW) { setPassword(DEMO_PW); submit(undefined, d.email, DEMO_PW) } }}
                  className="text-left rounded-lg px-3 py-2 hover:bg-[color:var(--color-brand-50)] dark:hover:bg-white/5 border border-transparent hover:border-[color:var(--border)] transition-colors">
                  <div className="text-[13px] font-bold ink">{d.role}</div><div className="text-[12px] muted truncate">{d.name}</div>
                </button>
              ))}
            </div>
          </div>}
          <p className="mt-5 flex items-start gap-2 text-[12px] faint"><ShieldCheck size={14} className="shrink-0 mt-0.5" />
            {MODE === 'supabase' ? 'Your data is stored securely on the Cephas CRM server. Each role sees only what its permissions allow.' : persistent ? 'This demo database lives in your browser and keeps your changes between visits.' : 'Your browser blocks local storage here, so changes last until you close the page.'}</p>
        </div>
      </main>
    </div>
  )
}
