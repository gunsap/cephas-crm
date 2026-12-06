// AI CRM Copilot. Answers in plain language from the CRM data only. Every number it
// quotes comes from a read-only SQL query that runs as the signed-in user, so row-level
// security applies: an executive's copilot sees only what that executive may see.
// Predictions are labelled as predictions. If Claude is not available in this view,
// a built-in assistant answers the common questions from the same analytics.
import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Bot, Database, Loader2, Send, Sparkles, Square, User2 } from 'lucide-react'
import { readOnly } from '../db/client'
import { useApp } from '../lib/app'
import * as A from '../lib/analytics'
import { resolvePeriod } from '../lib/period'
import { inr, pct } from '../lib/format'
import { PageHeader } from '../components/ui'

type Msg = { role: 'user' | 'assistant'; content: string; queries?: string[] }

const SCHEMA = `PostgreSQL schema "crm" (always prefix tables with crm.). Money columns ending _inr are in Indian rupees.
Views (use these for revenue and pipeline; they split each deal by sales-credit share so sums never double count):
- crm.v_revenue(order_id, order_code, order_date, customer_id, category_id, company_id, user_id, share_pct, owner_id, revenue_inr, is_export, country, customer_type, industry, status)
- crm.v_pipeline(opportunity_id, code, title, customer_id, category_id, company_id, user_id, share_pct, owner_id, stage, stage_seq, is_won, is_lost, is_open, probability, expected_close, created_at, closed_at, stage_changed_at, last_activity_at, stall_days, value_inr, weighted_inr, loss_reason)
Tables:
- crm.users(id, full_name, email, title, role_code ['sales_exec','sales_manager','md','marketing_exec','crm_admin','super_admin'], manager_id, is_active)
- crm.companies(id, code, name, short_name) ; crm.product_categories(id, code ['GLV' gloves,'MED' medical devices,'PLS' medical plastics], name, company_id)
- crm.product_families(id, category_id, name) ; crm.products(id, family_id, model_code, name, attributes jsonb, base_price, uom)
- crm.customers(id, code, legal_name, customer_type, industry, country, city, owner_id, status ['Prospect','Active','Dormant','Inactive'], key_account_tier, annual_potential, created_at)
- crm.customer_category_relationships(customer_id, category_id, status, owner_id, first_order_at, last_order_at)
- crm.leads(id, code, company_name, contact_person, country, customer_type, category_id, source_id, campaign_id, owner_id, priority, status ['New','Assigned','Contacted','Engaged','Qualified','Nurturing','Converted','Disqualified'], score, est_value, currency, created_at, first_contacted_at, last_activity_at)
- crm.lead_sources(id, name, channel)
- crm.opportunities(id, code, title, customer_id, category_id, product_id, quantity, unit_price, value, currency, expected_close, stage_id, probability, owner_id, loss_reason, win_reason, created_at, closed_at, last_activity_at)
- crm.opportunity_stages(id, category_id, name, seq, probability, is_won, is_lost)
- crm.quotations(id, number, version, is_latest, customer_id, opportunity_id, category_id, owner_id, currency, quote_date, valid_until, status, discount_pct, total)
- crm.sales_orders(id, code, customer_po, customer_id, opportunity_id, category_id, owner_id, order_date, currency, fx_rate, total, total_inr, status)
- crm.sales_order_items(order_id, product_id, variant_attrs jsonb, quantity, unit_price, amount)
- crm.samples(id, code, customer_id, opportunity_id, product_id, quantity, status, requested_at, dispatch_date, evaluation_result, owner_id)
- crm.activities(id, activity_type, subject, due_at, completed_at, outcome, owner_id, lead_id, customer_id, opportunity_id)
- crm.sales_targets(user_id, category_id, month_start, amount_inr)   -- monthly; quarter/year = sum of months; Indian FY starts 1 April
- crm.competitors(id, name) ; crm.opportunity_competitors(opportunity_id, competitor_id, competitor_price, our_advantage)
- crm.campaigns(id, name, campaign_type, category_id, start_date, end_date, budget_inr, status)
Function: crm.kpis(from date, to date, categories uuid[] default null, user uuid default null) returns jsonb with revenue, target, pipeline, weighted_pipeline, won, lost, orders, new_leads, overdue_followups, new_customers.`

const SUGGEST = [
  'How are we doing against target this financial year, by category?',
  'Which sales executive has the strongest weighted pipeline, and who is behind target?',
  'Which high-value opportunities have had no activity for three weeks?',
  'Who are our top 5 customers this year and what do they buy?',
  'What are the main reasons we lose deals in medical plastics?',
  'Summarise follow-ups that are overdue and who owns them.',
]

export default function Copilot() {
  const { user, can } = useApp()
  const [sample, setSample] = useState<any>(undefined)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState('')
  const abort = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { (async () => { try { const c = (window as any).claude; setSample(c?.use ? await c.use('sample') : null) } catch { setSample(null) } })() }, [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs, live])

  const ask = async (text: string) => {
    if (!text.trim() || busy) return
    const history: Msg[] = [...msgs, { role: 'user', content: text.trim() }]
    setMsgs(history); setInput(''); setBusy(true); setLive('')
    const queries: string[] = []
    try {
      if (!sample) { const a = await fallback(text); setMsgs([...history, { role: 'assistant', content: a, queries: ['built-in analytics'] }]); return }
      const today = new Date().toISOString().slice(0, 10)
      const system = `You are the CRM Copilot for Cephas Medicals group (Cephas Medical Pvt Ltd: medical devices and medical plastics, Chennai MEPZ SEZ; Cephas Safe Tech: industrial gloves, Virudhunagar).
Today is ${today}. The Indian financial year runs 1 April to 31 March. The user is ${user.full_name} (${user.role_name}).
Rules: 1) Never invent or estimate a figure. Every number you state must come from a run_sql result in this conversation. If the data does not answer the question, say so. 2) Clearly label any forecast or projection as a prediction based on weighted pipeline, not actual revenue. 3) Use revenue and pipeline from the credit views (v_revenue, v_pipeline) so shared deals are not double counted. 4) Format money in Indian style (₹ lakh / crore). 5) Be concise: a direct answer first, then a short table or bullets, then at most two suggested actions. 6) The data you see is limited to what this user is allowed to see; do not speculate about other data. 7) All records are clearly marked sample data in this demo.
${SCHEMA}`
      const convo = history.map((m) => ({ role: m.role, content: m.content }))
      convo[convo.length - 1] = { role: 'user', content: `${system}\n\nQuestion: ${text.trim()}` }
      abort.current = new AbortController()
      const res = await sample(convo, {
        modelTier: 'default', cache: false, signal: abort.current.signal,
        onText: ({ text: t }: { text: string }) => setLive(t),
        tools: [{
          name: 'run_sql', description: 'Run one read-only PostgreSQL SELECT against the CRM as the current user (row-level security applies). Returns up to 200 rows as JSON. Use aggregate queries; never select passwords.',
          inputSchema: { type: 'object', properties: { sql: { type: 'string', description: 'A single SELECT or WITH query' } }, required: ['sql'] },
          execute: async ({ sql }: { sql: string }) => {
            const s = String(sql || '').trim().replace(/;\s*$/, '')
            if (!/^(select|with)\b/i.test(s) || /;/.test(s)) throw new Error('Only a single SELECT query is allowed')
            queries.push(s)
            const rows = await readOnly(s)
            return { row_count: rows.length, rows: rows.slice(0, 200) }
          },
        }],
      })
      setMsgs([...history, { role: 'assistant', content: res.text || '(no answer)', queries }])
    } catch (e: any) {
      const msg = e?.code === 'not_granted' ? 'Claude is not enabled for this page, so the built-in assistant answered instead.\n\n' + (await fallback(text)) : e?.code === 'rate_limited' ? 'The Copilot is busy right now. Please try again in a minute.' : e?.name === 'AbortError' ? 'Stopped.' : `Sorry, that failed: ${e?.message || e}`
      setMsgs([...history, { role: 'assistant', content: msg, queries }])
    } finally { setBusy(false); setLive(''); abort.current = null }
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-140px)] min-h-[520px]">
      <PageHeader title={<span className="inline-flex items-center gap-2.5"><Sparkles className="text-[color:var(--color-brand-600)]" />AI CRM Copilot</span>}
        subtitle={<>Ask about targets, pipeline, customers and follow-ups. Answers use only CRM data you are allowed to see; forecasts are labelled as predictions. {sample === null && <b className="text-amber-600">Claude is not available in this view, so a built-in assistant answers common questions.</b>}</>} />
      <div className="card flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto scroll-thin p-5 space-y-5">
          {!msgs.length && (
            <div className="max-w-2xl mx-auto text-center pt-6">
              <div className="mx-auto h-14 w-14 rounded-2xl grid place-items-center bg-[color:var(--color-brand-50)] dark:bg-white/10 text-[color:var(--color-brand-700)] dark:text-[color:var(--color-mint)]"><Bot size={28} /></div>
              <h2 className="mt-4 text-[20px] font-extrabold ink">What would you like to know, {user.full_name.split(' ')[0]}?</h2>
              <p className="muted text-[14px] mt-1">Try one of these:</p>
              <div className="grid sm:grid-cols-2 gap-2 mt-5 text-left">{SUGGEST.filter((s) => can('records.view_all') || can('records.view_team') || !/executive/.test(s)).map((s) => (
                <button key={s} className="card p-3 text-[13.5px] ink hover:border-[color:var(--color-brand-400)] transition-colors text-left" onClick={() => ask(s)}>{s}</button>))}</div>
            </div>)}
          {msgs.map((m, i) => <Bubble key={i} m={m} />)}
          {busy && <Bubble m={{ role: 'assistant', content: live || '' }} pending />}
          <div ref={end} />
        </div>
        <form className="border-t bd p-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(input) }}>
          <input className="input flex-1" placeholder="Ask the Copilot…" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Ask the Copilot" disabled={busy} />
          {busy ? <button type="button" className="btn btn-outline" onClick={() => abort.current?.abort()}><Square size={14} />Stop</button>
            : <button className="btn btn-primary" disabled={!input.trim()}><Send size={15} />Ask</button>}
        </form>
      </div>
    </div>
  )
}

function Bubble({ m, pending }: { m: Msg; pending?: boolean }) {
  const mine = m.role === 'user'
  return (
    <div className={clsx('flex gap-3 max-w-3xl', mine ? 'ml-auto flex-row-reverse' : '')}>
      <span className={clsx('h-8 w-8 rounded-full grid place-items-center shrink-0', mine ? 'bg-[color:var(--color-brand-600)] text-white' : 'bg-[color:var(--color-brand-50)] dark:bg-white/10 text-[color:var(--color-brand-700)] dark:text-[color:var(--color-mint)]')}>{mine ? <User2 size={16} /> : <Bot size={16} />}</span>
      <div className={clsx('rounded-2xl px-4 py-3 text-[14px] leading-relaxed min-w-0', mine ? 'bg-[color:var(--color-brand-600)] text-white' : 'surface-2 ink')}>
        {pending && !m.content ? <span className="inline-flex items-center gap-2 muted"><Loader2 size={14} className="animate-spin" />Looking at the CRM data…</span> : <Markdown text={m.content} />}
        {!!m.queries?.length && <details className="mt-2 text-[12px] muted"><summary className="cursor-pointer inline-flex items-center gap-1"><Database size={12} />{m.queries.length} quer{m.queries.length > 1 ? 'ies' : 'y'} run (read-only, your access)</summary>
          {m.queries.map((qq, i) => <pre key={i} className="mt-1 whitespace-pre-wrap text-[11px] bg-black/5 dark:bg-white/5 rounded p-2 overflow-x-auto">{qq}</pre>)}</details>}
      </div>
    </div>
  )
}

// Minimal, safe markdown: paragraphs, bullets, bold, simple tables. Text only, no HTML.
function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/)
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>))
  return <>{blocks.map((b, i) => {
    const lines = b.split('\n').filter(Boolean)
    if (lines.length > 1 && lines.every((l) => l.trim().startsWith('|'))) {
      const rows = lines.filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l)).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
      return <div key={i} className="overflow-x-auto my-2"><table className="table text-[12.5px]"><thead><tr>{rows[0].map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>
    }
    if (lines.every((l) => /^\s*([-*•]|\d+\.)\s/.test(l))) return <ul key={i} className="list-disc pl-5 my-1.5 space-y-0.5">{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s/, ''))}</li>)}</ul>
    if (/^#{1,4}\s/.test(lines[0])) return <div key={i}><div className="font-extrabold mt-1">{inline(lines[0].replace(/^#+\s/, ''))}</div>{lines.slice(1).map((l, k) => <p key={k}>{inline(l)}</p>)}</div>
    return <p key={i} className="my-1.5 whitespace-pre-wrap">{inline(b)}</p>
  })}</>
}

// Built-in assistant: answers common questions from the shared analytics (never invents numbers)
async function fallback(text: string): Promise<string> {
  const t = text.toLowerCase()
  const r = resolvePeriod('fytd')
  const f = { from: r.from, to: r.to, cats: null, user: null }
  if (/target|achiev|doing/.test(t)) {
    const cats = await A.categoryTargets(f)
    const tot = cats.reduce((a: any, c: any) => ({ t: a.t + c.target, v: a.v + c.revenue }), { t: 0, v: 0 })
    return `**${r.label}: ${inr(tot.v)} booked against a target of ${inr(tot.t)} (${pct(tot.t ? (tot.v / tot.t) * 100 : 0, 0)}).**\n\n${cats.map((c: any) => `- ${c.name}: ${inr(c.revenue)} of ${inr(c.target)} (${pct(c.target ? (c.revenue / c.target) * 100 : 0, 0)}), weighted pipeline ${inr(c.weighted)}`).join('\n')}`
  }
  if (/pipeline|executive|behind|who/.test(t)) {
    const rows = A.rank(await A.execTable(f), await A.weights())
    return `**Weighted pipeline and achievement, ${r.label}:**\n\n${rows.map((x: any) => `- ${x.full_name}: weighted pipeline ${inr(x.weighted)}, ${pct(x.achievement, 0)} of target, pace ${pct(x.pace, 0)} of pro-rata`).join('\n')}\n\nBehind pace (under 70%): ${rows.filter((x: any) => x.pace < 70).map((x: any) => x.full_name).join(', ') || 'nobody'}.`
  }
  if (/customer|top/.test(t)) {
    const rows = await A.revenueBy(f, 'customer', 5)
    return `**Top customers, ${r.label}:**\n\n${rows.map((x: any, i: number) => `${i + 1}. ${x.name}: ${inr(x.v)} from ${x.orders} orders`).join('\n')}`
  }
  if (/lose|lost|reason/.test(t)) {
    const rows = await readOnly(`select coalesce(loss_reason, 'Not recorded') as r, count(*)::int n, sum(value_inr)::float v from crm.v_pipeline where is_lost and closed_at::date >= $1 group by 1 order by v desc limit 6`, [r.from])
    return `**Loss reasons, ${r.label}:**\n\n${rows.map((x: any) => `- ${x.r}: ${x.n} deals, ${inr(x.v)}`).join('\n')}`
  }
  if (/follow|overdue/.test(t)) {
    const rows = await readOnly(`select u.full_name, count(*)::int n from crm.activities a join crm.users u on u.id = a.owner_id where a.completed_at is null and a.due_at < now() group by 1 order by 2 desc`)
    return `**Overdue follow-ups:** ${rows.reduce((s: number, x: any) => s + x.n, 0)} in total.\n\n${rows.map((x: any) => `- ${x.full_name}: ${x.n}`).join('\n')}`
  }
  if (/idle|no activity|high.value|stalled/.test(t)) {
    const a = await A.alerts(f)
    return `**High-value opportunities idle for 14+ days:**\n\n${a.hv.map((o: any) => `- ${o.code} ${o.title}: ${inr(o.v)}, idle ${o.idle} days`).join('\n') || 'None.'}`
  }
  return 'The built-in assistant can answer questions about targets, executives and pipeline, top customers, loss reasons, overdue follow-ups and idle high-value deals. For free-form questions, open this CRM where Claude is enabled.'
}
