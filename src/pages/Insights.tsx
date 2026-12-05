import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../app/hooks'
import { useStore } from '../app/store'
import { Card, KPI, Note, Seg, AList, Pill, Empty, Btn } from '../components/ui'
import { Chart, C, PALETTE, Gauge, cssVar } from '../components/Chart'
import { useDrill } from '../components/DrillDown'
import { merchantAnalysis, subscriptionAnalysis, wasteDetection, healthIndicators, type WasteKind } from '../lib/intelligence'
import { buildInsights, visibleInsights, hideInsight, type Insight, type InsightSeverity } from '../lib/insights'
import { fmtMoney, fm2, fmtPct } from '../lib/money'
import { addDays, fmtD, monthEnd, monthStart, curMonth, mAdd, today } from '../lib/dates'

const SEV: Record<InsightSeverity, string> = { crit: 'Act on this', warn: 'Worth fixing', info: 'Good to know', good: 'Going well' }
const FIRST = 8
const WASTE_LABEL: Record<WasteKind, string> = { duplicate: 'Charged twice?', rising_subscription: 'Subscription went up', bank_fee: 'Bank / card fee', late_fee: 'Late fee', unused_subscription: 'Dormant subscription', spike: 'Spending spike', outlier: 'Unusually large' }

export function InsightsPage() {
  const { data, settings, insert, guarded, canEdit, saveSettings } = useData(); const c = C(); const pal = PALETTE()
  // Add to Bills (0.19.0): a detected recurring charge becomes a recurring item with the amount, cadence, next date, account and category of its last charge
  const addToBills = (r: { name: string; amount: number; cadence: string; next: string; last: string; lastAmount: number }) => guarded(async () => {
    const lastTx = data.transactions.filter(t => t.kind === 'expense' && (t.payee || '').trim().toLowerCase() === r.name.trim().toLowerCase()).sort((a, b) => b.date.localeCompare(a.date))[0]
    const freq = r.cadence === 'weekly' ? 'weekly' : r.cadence === 'biweekly' ? 'biweekly' : r.cadence === 'quarterly' ? 'quarterly' : r.cadence === 'yearly' ? 'yearly' : 'monthly'
    const next = r.next >= today() ? r.next : today()
    await insert('recurring', { name: r.name, payee: r.name, kind: 'subscription', amount: Math.round((r.lastAmount || r.amount) * 100) / 100, amount_varies: false, frequency: freq, day_of_month: freq === 'monthly' || freq === 'quarterly' || freq === 'yearly' ? +next.slice(8) : null, next_due: next, account_id: lastTx?.account_id || null, category_id: lastTx?.category_id || null, autopay: true, reminder_days: 3, status: 'Active', sort_order: data.recurring.length + 1 })
  }, `${r.name} added to Bills & Subscriptions`)
  const [win, setWin] = useState<'30' | 'month' | '90'>('30'); const [look, setLook] = useState<3 | 6>(3)
  const [from, to] = useMemo(() => (win === 'month' ? [monthStart(curMonth()), monthEnd(curMonth())] : [addDays(today(), -(+win) + 1), today()]), [win])
  const merchants = useMemo(() => merchantAnalysis(data, from, to), [data, from, to])
  const subs = useMemo(() => subscriptionAnalysis(data), [data])
  const waste = useMemo(() => wasteDetection(data, today(), 90), [data])
  const health = useMemo(() => healthIndicators(data, settings, look), [data, settings, look])
  const wasteTotal = waste.filter(w => w.kind !== 'unused_subscription' && w.kind !== 'rising_subscription').reduce((a, w) => a + w.amount, 0)
  const top = merchants.slice(0, 12); const drill = useDrill()
  // Insights (0.40.0): the list is worked out from the transactions each time; each one opens the exact transactions it stands on
  const allInsights = useMemo(() => buildInsights(data, settings, today()), [data, settings]); const [more, setMore] = useState(false)
  const insights = useMemo(() => visibleInsights(allInsights, settings.insightHide, today()), [allInsights, settings.insightHide]); const hiddenN = allInsights.length - insights.length
  const see = (i: Insight) => { if (i.drill) drill(i.title, i.drill, i.why) }
  // one save at a time: each reads the map the save before it wrote, so hiding two in quick succession keeps both
  const hideQueue = useRef<Promise<unknown>>(Promise.resolve())
  const hide = (i: Insight) => { const next = hideQueue.current.catch(() => {}).then(() => guarded(() => saveSettings({ insightHide: hideInsight(useStore.getState().settings().insightHide, i.id, today()) }), 'Hidden for 30 days')); hideQueue.current = next; return next }
  const showHidden = () => guarded(() => saveSettings({ insightHide: {} }), 'Showing every insight again')
  const fix = (i: Insight) => { const f = i.fix; if (!f) return
    if (f.kind === 'not_duplicate') return guarded(() => useStore.getState().notDuplicates(f.ids), 'Kept as two separate charges')
    return guarded(() => useStore.getState().mergeDuplicates(f.out, [f.into], { kind: 'transfer', to_account_id: f.to }), 'Counted as one transfer — undo it in Transactions → Duplicates') }
  const prevMonths = [...Array(look)].map((_, i) => mAdd(curMonth(), -(look - i)))
  const gcol = (n: number) => (n >= 70 ? c.good : n >= 40 ? c.warn : c.crit)
  const steps = [{ range: [0, 40] as [number, number], color: c.critSoft }, { range: [40, 70] as [number, number], color: cssVar('--warn-soft') }, { range: [70, 100] as [number, number], color: cssVar('--good-soft') }]
  return <>
    <div className="kpis" style={{ marginBottom: 16 }}>
      <KPI l="Monthly burn rate" v={fmtMoney(health.burnRate)} cls="warn" s={`spending + loan payments · ${health.months ? `avg of ${Math.abs(health.months - Math.round(health.months)) < 0.05 ? Math.round(health.months) : health.months.toFixed(1)} completed month${Math.abs(health.months - 1) < 0.05 ? '' : 's'} on file` : `no completed month on file in the last ${prevMonths.length}`}`} />
      <KPI l="Savings rate" v={fmtPct(health.savingsRate)} cls={health.savingsRate == null ? 'idle' : health.savingsRate >= settings.savingsTargetPct / 100 ? 'good' : 'warn'} s={`target ${settings.savingsTargetPct}% · income ${fmtMoney(health.income)}/mo`} />
      <KPI l="Expense ratio" v={fmtPct(health.expenseRatio)} cls={health.expenseRatio == null ? 'idle' : health.expenseRatio <= 0.8 ? 'good' : health.expenseRatio <= 1 ? 'warn' : 'crit'} s="spending + loan payments ÷ income" />
      <KPI l="Months covered" v={health.monthsCovered == null ? '—' : health.monthsCovered.toFixed(1)} cls={health.monthsCovered == null ? 'idle' : health.monthsCovered >= settings.runwayGreen ? 'good' : health.monthsCovered >= settings.runwayYellow ? 'warn' : 'crit'} s="cash on hand ÷ burn rate, if income stopped" />
      <KPI l="Subscriptions" v={fmtMoney(subs.monthly) + '/mo'} cls={subs.detectedUnknown.length ? 'warn' : 'info'} s={`${subs.count} items · ${fmtMoney(subs.annual)}/yr${subs.detectedUnknown.length ? ` · ${subs.detectedUnknown.length} not in Bills` : ''}`} />
      <KPI l="Waste found" v={fmtMoney(wasteTotal)} cls={wasteTotal > 0 ? 'crit' : 'good'} s={`${waste.length} findings · last 90 days`} />
    </div>
    <div className="grid g12">
      <Card span={12} title="Insights for you" hint="what your own transactions say, most important first · open any one to see exactly which transactions it means" right={hiddenN > 0 && canEdit ? <Btn sm onClick={showHidden}>Show {hiddenN} hidden</Btn> : undefined}>
        {insights.length === 0 ? <Empty>{allInsights.length ? 'Every insight is hidden for now.' : 'Nothing to point out yet — insights appear once there are a few weeks of transactions.'}</Empty> : <div className="insights" data-testid="insights">
          {(more ? insights : insights.slice(0, FIRST)).map(i => <div key={i.id} className={`insight sev-${i.severity}`} data-kind={i.kind}>
            <div className="insight-main"><div className="insight-h"><Pill cls={i.severity}>{SEV[i.severity]}</Pill> <b>{i.title}</b></div>
              <div className="insight-why">{i.why}</div>
              {i.action && <div className="insight-do"><b>What to do:</b> {i.action}</div>}</div>
            <div className="insight-side">{i.impactLabel && <div className="insight-worth">{i.impactLabel}</div>}
              <div className="insight-acts">
                {i.drill && i.count > 0 && <Btn sm primary onClick={() => see(i)}>See the {i.count === 1 ? 'transaction' : `${i.count} transactions`}</Btn>}
                {i.fix && canEdit && <Btn sm onClick={() => fix(i)}>{i.fix.kind === 'not_duplicate' ? 'Not a duplicate' : 'Count as one transfer'}</Btn>}
                {i.link && <Link to={i.link.to} className="btn sm">{i.link.label}</Link>}
                {canEdit && <Btn sm onClick={() => hide(i)} title="Put this one away for 30 days">Hide</Btn>}
              </div></div>
          </div>)}
          {insights.length > FIRST && <div style={{ marginTop: 8 }}><Btn sm onClick={() => setMore(m => !m)}>{more ? 'Show fewer' : `Show all ${insights.length}`}</Btn></div>}
        </div>}
      </Card>

      <Card span={4} title="Cash-flow score" hint="savings rate vs target + months of cover" right={<Seg value={String(look) as '3' | '6'} options={[['3', '3 mo'], ['6', '6 mo']]} onChange={v => setLook(+v as 3 | 6)} />}>
        <Gauge value={health.cashFlowScore} max={100} label={`${health.cashFlowScore} / 100`} color={gcol(health.cashFlowScore)} steps={steps} />
        <Note>60% how close your savings rate is to the {settings.savingsTargetPct}% target, 40% how many months of spending your cash covers (green at {settings.runwayGreen}).</Note>
      </Card>
      <Card span={4} title="Spending-efficiency score" hint="discretionary share, essentials vs income, fees">
        <Gauge value={health.efficiencyScore} max={100} label={`${health.efficiencyScore} / 100`} color={gcol(health.efficiencyScore)} steps={steps} />
        <Note>Essentials {fmtPct(health.essentialShare)} · discretionary {fmtPct(health.discretionaryShare)} of spending. Fees and interest pull this down fast.</Note>
      </Card>
      <Card span={4} title="What to look at">{health.notes.length ? <AList items={health.notes.map(n => ({ c: 'warn', t: n }))} /> : <AList items={[{ c: 'good', t: 'Nothing stands out', m: 'savings rate, cover and discretionary share are all inside your targets' }]} />}</Card>

      <Card span={12} title="Waste detection" hint="charges that look billed twice, fees, late fees, rising or dormant subscriptions, spikes and outliers · last 90 days">
        {waste.length === 0 ? <Empty>Nothing looks wasteful in the last 90 days.</Empty> : <div className="tblwrap"><table className="tbl"><thead><tr><th>Finding</th><th>Detail</th><th>Date</th><th className="num">Amount</th><th></th></tr></thead><tbody>
          {waste.map((w, i) => <tr key={i}><td><Pill cls={w.severity}>{WASTE_LABEL[w.kind]}</Pill> <b>{w.title}</b></td><td style={{ color: 'var(--ink-2)' }}>{w.detail}</td><td>{fmtD(w.date)}</td><td className="num">{fm2(w.amount)}</td><td>{w.txnIds.length > 0 && <Btn sm onClick={() => drill(w.title, { from: addDays(today(), -120), to: today(), ids: w.txnIds }, w.detail)}>See</Btn>}{w.txnIds.length > 0 && <Link to={`/transactions?ids=${w.txnIds.join(',')}`} className="btn sm">Open</Link>}{w.kind === 'duplicate' && canEdit && <Btn sm onClick={() => guarded(() => useStore.getState().notDuplicates(w.txnIds), 'Kept as two separate charges')}>Not a duplicate</Btn>}{(w.kind === 'unused_subscription' || w.kind === 'rising_subscription') && <Link to="/bills" className="btn sm">Bills</Link>}</td></tr>)}
        </tbody></table></div>}
      </Card>

      <Card span={7} title="Merchants" hint="where the money goes" right={<Seg value={win} options={[['30', '30 days'], ['month', 'This month'], ['90', '90 days']]} onChange={setWin} />}>
        {top.length === 0 ? <Empty>No spending in this window.</Empty> : <>
          <Chart title="Spending by merchant" onPick={p => { const m = top[top.length - 1 - p.index]; if (m) drill(m.name, { from, to, flow: 'purchases', merchant: m.key }, 'Every purchase from this merchant, as the chart counts them — refunds are not taken off here.') }} data={[{ type: 'bar', orientation: 'h', x: top.map(m => m.total).reverse(), y: top.map(m => m.name).reverse(), marker: { color: top.map((_, i) => pal[i % pal.length]).reverse() }, hovertemplate: '%{y}: $%{x:,.2f}<extra></extra>' }]} layout={{ showlegend: false, xaxis: { tickprefix: '$' }, yaxis: { automargin: true }, margin: { l: 10 } }} height={Math.max(220, 26 * top.length + 60)} />
          {/* 0.40.0: the list scrolls inside the card past about a dozen rows. Left to grow, 25 merchants made this card — and the Subscriptions
              card beside it, which matches its height — so tall that the subscription chart outgrew half the screen. */}
          <div className="tblwrap" style={{ marginTop: 8, maxHeight: 440 }}><table className="tbl"><thead><tr><th>Merchant</th><th className="num">Visits</th><th className="num">Total</th><th className="num">Avg</th><th className="num">vs prior</th><th>Categories</th></tr></thead><tbody>
            {merchants.slice(0, 25).map(m => <tr key={m.key}><td><b>{m.name}</b></td><td className="num">{m.count}</td><td className="num">{fm2(m.total)}</td><td className="num">{fm2(m.avg)}</td><td className="num" style={{ color: m.change == null ? 'var(--ink-3)' : m.change > 0.1 ? 'var(--crit)' : m.change < -0.1 ? 'var(--good)' : undefined }}>{m.change == null ? 'new' : (m.change > 0 ? '+' : '') + Math.round(m.change * 100) + '%'}</td><td style={{ color: 'var(--ink-2)' }}>{m.categories.join(', ')}</td></tr>)}
          </tbody></table></div></>}
      </Card>

      <Card span={5} className="subs-card" title="Subscriptions & recurring charges" hint="from Bills plus charges detected in the ledger">
        <div className={`subs-body parts-${subs.detectedUnknown.length > 0 ? 3 : 2}`} data-testid="subs-body">
        <section className="subs-part" aria-label="Subscriptions and recurring charges"><div className="tblwrap"><table className="tbl"><thead><tr><th>Service</th><th className="num">/mo</th><th className="num">/yr</th><th>Last</th><th></th></tr></thead><tbody>
          {subs.items.map((s, i) => <tr key={i}><td><b>{s.name}</b>{s.rising && <> <Pill cls="warn">↑ price</Pill></>}</td><td className="num">{fm2(s.monthly)}</td><td className="num">{fm2(s.annual)}</td><td>{s.lastCharged ? fmtD(s.lastCharged) : '—'}</td><td>{s.source === 'detected' ? <Pill cls="info">detected</Pill> : null}</td></tr>)}
          <tr><td><b>Total</b></td><td className="num"><b>{fm2(subs.monthly)}</b></td><td className="num"><b>{fm2(subs.annual)}</b></td><td colSpan={2}></td></tr>
        </tbody></table></div></section>
        {subs.detectedUnknown.length > 0 && <section className="subs-part" aria-label="Recurring charges not in Bills"><div className="gm-h">Recurring charges not in Bills &amp; Subscriptions <span className="hint">add them so the forecast, reminders and alerts include them</span></div>
          <div className="tblwrap"><table className="tbl"><caption className="sr-only">Detected recurring charges</caption><thead><tr><th scope="col">Charge</th><th scope="col">Every</th><th scope="col" className="num">Amount</th><th scope="col">Next expected</th><th scope="col" /></tr></thead><tbody>
            {subs.detectedUnknown.map(r => <tr key={r.key}><td><b>{r.name}</b> <span className="note" style={{ display: 'inline', margin: 0 }}>seen {r.count}×</span></td><td>{r.cadence === 'other' ? `${r.everyDays} days` : r.cadence}</td><td className="num">{fm2(r.lastAmount || r.amount)}</td><td>{fmtD(r.next)}</td><td>{canEdit ? <Btn sm primary onClick={() => addToBills(r)}>+ Add to Bills</Btn> : <Link to="/bills">Bills</Link>}</td></tr>)}
          </tbody></table></div></section>}
        <section className="subs-part subs-chartpart"><Chart title="Subscription cost by service" data={[{ type: 'bar', x: subs.items.slice(0, 10).map(s => s.name), y: subs.items.slice(0, 10).map(s => s.monthly), marker: { color: c.blue }, hovertemplate: '%{x}: $%{y:,.2f}/mo<extra></extra>' }]} layout={{ showlegend: false, yaxis: { tickprefix: '$' }, xaxis: { type: 'category' } }} height={150} fill fit className="subs-chart" /></section>
        </div>
      </Card>
    </div>
  </>
}
