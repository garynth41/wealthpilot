// Insights (0.40.0): what the household's own transactions say, most important first — each one with the figures behind it, what to do
// about it, what it is worth, and the exact transactions it stands on (a DrillFilter the page opens in the drill-down panel).
//
// Rules of the house:
//   • every figure comes from the same functions the rest of the app uses (rangeStat, drillLines, healthIndicators), so an insight never
//     disagrees with the chart beside it;
//   • nothing is stored — the list is worked out from the data each time, and an insight goes away when what caused it does;
//   • accounts left out of the figures, void rows, hidden duplicates and rows left out of the budget are not read;
//   • an insight is a finding plus one concrete step, never a lecture. Pure functions; the page only renders.
import type { Data, Settings, Transaction } from '../app/data/types'
import { addDays, diffDays, fmtD, mAdd, mLabel, monthEnd, monthStart, today } from './dates'
import { fm2, fmtMoney, round2, sum } from './money'
import { accountLookup, budgetable, firstOnFile, monthOnFile, monthsOnFile, rangeStat } from './budget'
import { doubleCharges, feeKind, healthIndicators, merchantKey, subscriptionAnalysis } from './intelligence'
import { merchantIdentity } from './merchants'
import { moneyChecks, checkSummary } from './moneyCheck'
import { origin, transferPairs, type DTxn } from './dedupe'
import { unconfirmedEntries } from './unconfirmed'
import { drillLines, lineIds, type DrillFilter } from './drill'
import { recActive } from './recurring'

export type InsightKind =
  | 'savings_rate' | 'fees' | 'returned' | 'ran_short' | 'habit' | 'category_habit' | 'category_up' | 'subscriptions' | 'pay_later'
  | 'uncategorized' | 'double_charge' | 'unconfirmed' | 'own_transfer' | 'money_check' | 'savings_back_out' | 'same_account_twice' | 'feed_stopped' | 'good'
export type InsightSeverity = 'crit' | 'warn' | 'info' | 'good'
/** A one-press fix an insight can offer: mark two charges as really two, or count the two halves of a move between your own accounts as one transfer. */
export type InsightFix = { kind: 'not_duplicate'; ids: string[] } | { kind: 'one_transfer'; out: string; into: string; to: string }
export interface Insight {
  /** stable for as long as the finding is the same — what "hide for 30 days" remembers */
  id: string; kind: InsightKind; severity: InsightSeverity
  title: string
  /** what was found, with the figures */
  why: string
  /** the one thing to do about it; '' when there is nothing to do (something going well) */
  action: string
  /** dollars at stake, for ranking; 0 when it is not about an amount */
  impact: number
  /** the same in words ("about $96 a year"); '' when there is none */
  impactLabel: string
  /** the exact transactions behind it — null when it is about accounts, not transactions */
  drill: DrillFilter | null
  /** how many transactions the drill-down lists */
  count: number
  /** where to act on it */
  link?: { to: string; label: string }
  fix?: InsightFix
}

/** The window most insights read. */
export const INSIGHT_DAYS = 90
/** Fees, returned payments and overdraft cover are rarer: these read a longer window. */
export const RARE_DAYS = 120
const RETURN_RX = /\b(nsf|insufficient funds|return(?:ed)? (?:of )?(?:posted )?(?:check|item|payment|ach|deposit)|stop payment|unpaid item|chargeback)\b/i
const SHORT_RX = /\b(overdraft protection|od protection|overdraft (?:xfer|transfer))\b/i
const LATER_RX = /\b(affirm|klarna|afterpay|sezzle|zip ?pay|quadpay|koalafi|pay in 4|uplift|splitit|perpay|snap finance|acima|progressive leasing|flexshopper)\b/i
const RANK: Record<InsightSeverity, number> = { crit: 0, warn: 1, info: 2, good: 3 }
const text = (t: Transaction) => `${t.payee || ''} ${t.memo || ''}`
const label = (t: Transaction) => (t.payee || 'No payee').replace(/\s+/g, ' ').trim().slice(0, 40)
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
const list = (a: string[]) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const up50 = (n: number) => Math.ceil(n / 50) * 50

/** Insights the household has not hidden: `hide` maps an insight id to the day it may be shown again. */
export const visibleInsights = (all: Insight[], hide: Record<string, string> | null | undefined, asOf = today()) => all.filter(i => !(hide && hide[i.id] && hide[i.id] > asOf))
/** `hide` with this insight put away for `days`, and entries that have run out dropped. */
export function hideInsight(hide: Record<string, string> | null | undefined, id: string, asOf = today(), days = 30): Record<string, string> {
  const out: Record<string, string> = {}; for (const [k, v] of Object.entries(hide || {})) if (v > asOf) out[k] = v
  out[id] = addDays(asOf, days); return out
}

export function buildInsights(d: Data, s: Settings, asOf = today()): Insight[] {
  const out: Insight[] = []
  const first = firstOnFile(d); if (!first) return out
  const acct = accountLookup(d); const acctName = (id?: string | null) => acct(id)?.name || 'an account'
  const from = addDays(asOf, -INSIGHT_DAYS + 1), rareFrom = addDays(asOf, -RARE_DAYS + 1)
  const liveTx = d.transactions.filter(t => t.status !== 'void' && !t.duplicate_of && budgetable(t) && t.date <= asOf)   // nothing left out of the figures is read
  const inW = liveTx.filter(t => t.date >= from), rare = liveTx.filter(t => t.date >= rareFrom)
  /** the days of the window the household actually has data for — a yearly pace is never worked out from less than three weeks */
  const daysOn = Math.min(INSIGHT_DAYS, diffDays(asOf, first) + 1), rareOn = Math.min(RARE_DAYS, diffDays(asOf, first) + 1)
  const yearly = (total: number, days: number) => round2(total / Math.max(1, days) * 365)
  const idsOf = (ids: string[], f = from): DrillFilter => ({ from: f, to: asOf, ids })
  const windowWords = daysOn >= INSIGHT_DAYS ? `the last ${INSIGHT_DAYS} days` : `the ${daysOn} days on file`
  const rareWords = rareOn >= RARE_DAYS ? 'the last 4 months' : `the ${rareOn} days on file`
  const m0 = asOf.slice(0, 7), lastM = mAdd(m0, -1)

  // ---- how much of the income is kept ----
  const h = healthIndicators(d, s, 3, asOf)
  if (h.months > 0 && h.savingsRate != null && h.income > 0) {
    const target = s.savingsTargetPct / 100; const f3 = monthStart(mAdd(m0, -3)), t3 = monthEnd(lastM)
    const st = rangeStat(d, f3, t3); const disc = d.categories.filter(c => c.priority === 'Discretionary').map(c => ({ name: c.name, per: round2((st.byCat[c.name] || 0) / h.months) })).filter(c => c.per >= 20).sort((a, b) => b.per - a.per).slice(0, 3)
    const flex: DrillFilter = { from: f3, to: t3, priority: 'Discretionary' }; const n = drillLines(d, flex).length
    const span = `Over the last ${h.months === 1 ? 'full month' : `${Math.round(h.months)} full months`}: about ${fmtMoney(h.income)} a month came in and ${fmtMoney(h.burnRate)} went out.`
    if (h.savingsRate < target) {
      const gap = Math.round((target - h.savingsRate) * h.income)
      out.push({ id: 'savings_rate', kind: 'savings_rate', severity: h.savingsRate < 0 ? 'crit' : 'warn',
        title: h.savingsRate < 0 ? `You spent about ${fmtMoney(h.burnRate - h.income)} a month more than came in` : `You kept ${Math.round(h.savingsRate * 100)}% of your income — your target is ${s.savingsTargetPct}%`,
        why: span, action: `Reaching the target takes about ${fmtMoney(gap)} a month.${disc.length ? ` The flexible spending is where it can come from, largest first: ${list(disc.map(c => `${c.name} (${fmtMoney(c.per)} a month)`))}.` : ''}`,
        impact: gap * 12, impactLabel: `${fmtMoney(gap * 12)} a year to reach your target`, drill: n ? flex : null, count: n, link: { to: '/budget', label: 'Budget' } })
    } else out.push({ id: 'savings_rate', kind: 'good', severity: 'good', title: `You kept ${Math.round(h.savingsRate * 100)}% of your income — above your ${s.savingsTargetPct}% target`, why: span, action: 'Keep it going: send the extra to the goal or the debt that matters most while it is there.', impact: 0, impactLabel: '', drill: null, count: 0, link: { to: '/goals', label: 'Goals' } })
  }

  // ---- fees ----
  const feeRows = rare.filter(t => t.kind === 'expense' && budgetable(t) && feeKind(d, t))
  if (feeRows.length) {
    const total = round2(sum(feeRows.map(t => t.amount))); const late = feeRows.filter(t => feeKind(d, t) === 'late')
    const groups = new Map<string, { name: string; n: number; total: number; months: Set<string> }>()
    for (const t of feeRows) { const k = merchantKey(t.payee) + '|' + (t.memo || '').toLowerCase().trim(); const g = groups.get(k) || { name: label(t), n: 0, total: 0, months: new Set<string>() }; g.n++; g.total = round2(g.total + t.amount); g.months.add(t.date.slice(0, 7)); groups.set(k, g) }
    const gs = [...groups.values()].sort((a, b) => b.total - a.total); const monthly = gs.find(g => g.months.size >= 2)
    out.push({ id: 'fees', kind: 'fees', severity: late.length ? 'crit' : 'warn', title: `Fees took ${fm2(total)} in ${rareWords}`,
      why: `${plural(feeRows.length, 'charge')}: ${list(gs.slice(0, 3).map(g => `${g.name}${g.n > 1 ? ` ×${g.n}` : ''} (${fm2(g.total)})`))}${gs.length > 3 ? `, and ${gs.length - 3} more` : ''}.`,
      action: monthly ? `"${monthly.name}" comes back every month. Ask the bank what waives it — a minimum balance or a direct deposit usually does — or move to an account without one.${late.length ? ' Autopay for at least the minimum stops the late fees.' : ''}` : late.length ? 'Late fees stop with autopay for at least the minimum, and a reminder a few days before each due date.' : 'Each of these can be avoided: a low-balance alert on the account catches most of them before they are charged.',
      impact: yearly(total, rareOn), impactLabel: rareOn >= 21 ? `about ${fmtMoney(yearly(total, rareOn))} a year at this pace` : '', drill: idsOf(feeRows.map(t => t.id), rareFrom), count: feeRows.length })
  } else if (rareOn >= 60) out.push({ id: 'no_fees', kind: 'good', severity: 'good', title: `No bank fees or late fees in ${rareWords}`, why: 'Nothing in the ledger reads as a fee, a late charge or interest on a missed payment.', action: '', impact: 0, impactLabel: '', drill: null, count: 0 })

  // ---- payments that came back ----
  const back = rare.filter(t => RETURN_RX.test(text(t)) && !(t.kind === 'expense' && /\bfees?\b/i.test(text(t))))
  if (back.length) {
    const newest = back.map(t => t.date).sort().pop()!
    out.push({ id: 'returned', kind: 'returned', severity: diffDays(asOf, newest) <= 45 ? 'crit' : 'warn', title: `${plural(back.length, 'payment')} ${back.length === 1 ? 'was' : 'were'} returned or stopped in ${rareWords}`,
      why: `${list(back.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).map(t => `${label(t)} ${fm2(t.amount)} on ${fmtD(t.date)}`))}${back.length > 3 ? `, and ${back.length - 3} more` : ''}.`,
      action: 'A payment that bounces usually brings a fee from the bank, another from the company owed, and can be reported as late. Check that each one was paid again, and move the due date of any bill that keeps landing before payday.',
      impact: sum(back.map(t => t.amount)), impactLabel: '', drill: idsOf(back.map(t => t.id), rareFrom), count: back.length, link: { to: '/bills', label: 'Bills' } })
  }

  // ---- the account ran short and savings covered it ----
  const pulls = new Map<string, Transaction>(); for (const t of rare) if (SHORT_RX.test(text(t)) && !/\bfees?\b/i.test(text(t))) { const k = `${t.date}|${Math.round(t.amount * 100)}`; if (!pulls.has(k)) pulls.set(k, t) }
  if (pulls.size >= 2) {
    const ps = [...pulls.values()].sort((a, b) => b.date.localeCompare(a.date)); const total = round2(sum(ps.map(t => t.amount))), big = Math.max(...ps.map(t => t.amount))
    out.push({ id: 'ran_short', kind: 'ran_short', severity: ps.length >= 4 ? 'warn' : 'info', title: `Checking ran short ${ps.length} times in ${rareWords}`,
      why: `Overdraft protection moved ${fm2(total)} in to cover it — ${fm2(big)} at the most, last on ${fmtD(ps[0].date)}.`,
      action: `Each one means the account reached zero before the next paycheck. A standing cushion of about ${fmtMoney(up50(big))} in checking, or moving one large bill to just after payday, would stop most of them.`,
      impact: total, impactLabel: '', drill: idsOf(ps.map(t => t.id), rareFrom), count: ps.length, link: { to: '/forecast', label: 'Cash flow forecast' } })
  }

  // ---- habits: one merchant many times, then one flexible category many times ----
  const purchases = inW.filter(t => t.kind === 'expense' && budgetable(t)); const habitKeys = new Set<string>()
  if (daysOn >= 21) {
    const by = new Map<string, Transaction[]>(); for (const t of purchases) { const k = merchantIdentity(t.payee).key; if (k === 'unknown' || k.startsWith('via ') || feeKind(d, t)) continue; const a = by.get(k); if (a) a.push(t); else by.set(k, [t]) }
    const habits = [...by.entries()].map(([key, txs]) => ({ key, txs, total: round2(sum(txs.map(t => t.amount))) })).filter(x => x.txs.length >= 8 && x.total >= 100 && x.total / x.txs.length <= 40).sort((a, b) => b.total - a.total).slice(0, 2)
    for (const x of habits) {
      habitKeys.add(x.key); const avg = round2(x.total / x.txs.length), perWeek = x.txs.length / (daysOn / 7), name = label(x.txs.slice().sort((a, b) => b.date.localeCompare(a.date))[0])
      out.push({ id: 'habit:' + x.key, kind: 'habit', severity: 'info', title: `${name}: ${x.txs.length} purchases, ${fmtMoney(x.total)} in ${windowWords}`,
        why: `About ${fm2(avg)} a time, ${perWeek >= 1.5 ? `${Math.round(perWeek)} times a week` : 'about once a week'} — ${fmtMoney(yearly(x.total, daysOn))} a year at this pace.`,
        action: `One fewer a week keeps about ${fmtMoney(avg * 52)} a year.`, impact: round2(avg * 52), impactLabel: `${fmtMoney(avg * 52)} a year for one fewer a week`, drill: idsOf(x.txs.map(t => t.id)), count: x.txs.length })
    }
    const flexLines = drillLines(d, { from, to: asOf, priority: 'Discretionary' }); const byCat = new Map<string, typeof flexLines>()
    for (const l of flexLines) { const n = d.categories.find(c => c.id === l.category_id)?.name; if (!n) continue; const a = byCat.get(n); if (a) a.push(l); else byCat.set(n, [l]) }
    // purchases are counted by transaction — a receipt split into several slices is one purchase
    const cats = [...byCat.entries()].map(([name, ls]) => ({ name, ls, n: lineIds(ls).length, total: round2(sum(ls.map(l => l.amount))) })).filter(x => x.n >= 12 && x.total >= 300).sort((a, b) => b.total - a.total)
    let shown = 0
    for (const x of cats) {
      if (shown >= 2) break
      const mer = new Map<string, { name: string; total: number }>(); for (const l of x.ls) { const k = merchantIdentity(l.txn.payee).key; const m = mer.get(k) || { name: label(l.txn), total: 0 }; m.total = round2(m.total + l.amount); mer.set(k, m) }
      const top = [...mer.entries()].sort((a, b) => b[1].total - a[1].total)
      if (top[0] && habitKeys.has(top[0][0]) && top[0][1].total >= x.total * 0.8) continue   // that merchant's own insight already says it
      const fifth = yearly(x.total * 0.2, daysOn); shown++
      out.push({ id: 'category_habit:' + x.name, kind: 'category_habit', severity: 'info', title: `${x.name}: ${x.n} purchases, ${fmtMoney(x.total)} in ${windowWords}`,
        why: `About ${fmtMoney(x.total / daysOn * 30.4)} a month. Most of it went to ${list(top.slice(0, 3).map(([, m]) => `${m.name} (${fmtMoney(m.total)})`))}.`,
        action: `Trimming this by a fifth keeps about ${fmtMoney(fifth)} a year — a budget line for it shows you how the month is going while there is still time to change it.`,
        impact: fifth, impactLabel: `${fmtMoney(fifth)} a year for a fifth less`, drill: { from, to: asOf, category: x.name, priority: 'Discretionary' }, count: x.ls.length, link: { to: '/budget', label: 'Budget' } })
    }
  }

  // ---- a category well above its usual month ----
  const prior = [2, 3, 4].map(i => mAdd(m0, -i)); const nPrior = monthsOnFile(d, prior, asOf)
  if (monthOnFile(d, lastM, asOf) >= 1 && nPrior >= 2) {
    const cur = rangeStat(d, monthStart(lastM), monthEnd(lastM)), base = rangeStat(d, monthStart(prior[2]), monthEnd(prior[0]))
    const fixed = new Set(d.categories.filter(c => c.cost_type === 'Fixed').map(c => c.name))
    const ups = Object.entries(cur.byCat).filter(([name]) => name !== 'Uncategorized' && !fixed.has(name)).map(([name, v]) => ({ name, v: round2(v), usual: round2((base.byCat[name] || 0) / nPrior) })).map(x => ({ ...x, diff: round2(x.v - x.usual) })).filter(x => x.v >= 100 && x.diff >= Math.max(75, x.usual * 0.3)).sort((a, b) => b.diff - a.diff).slice(0, 3)
    for (const x of ups) { const f: DrillFilter = { from: monthStart(lastM), to: monthEnd(lastM), category: x.name }
      out.push({ id: `category_up:${lastM}:${x.name}`, kind: 'category_up', severity: x.diff >= 300 ? 'warn' : 'info', title: `${x.name} was ${fmtMoney(x.diff)} above usual in ${mLabel(lastM)}`,
        why: x.usual > 0 ? `${fmtMoney(x.v)} against a usual ${fmtMoney(x.usual)} a month.` : `${fmtMoney(x.v)}, where the months before had none.`,
        action: 'Open the list to see what made the difference. One large purchase is a one-off; many small ones are a habit worth a budget line.', impact: x.diff, impactLabel: `${fmtMoney(x.diff)} over a usual month`, drill: f, count: drillLines(d, f).length }) }
    if (base.spend > 0 && cur.spend < base.spend / nPrior * 0.9) { const less = round2(base.spend / nPrior - cur.spend)
      out.push({ id: 'spend_down:' + lastM, kind: 'good', severity: 'good', title: `Spending in ${mLabel(lastM)} was ${fmtMoney(less)} below your usual month`, why: `${fmtMoney(cur.spend)} against a usual ${fmtMoney(base.spend / nPrior)}.`, action: 'Move the difference somewhere it stays — a goal or the smallest debt — before it is absorbed.', impact: 0, impactLabel: '', drill: { from: monthStart(lastM), to: monthEnd(lastM) }, count: drillLines(d, { from: monthStart(lastM), to: monthEnd(lastM) }).length, link: { to: '/goals', label: 'Goals' } }) }
  }

  // ---- subscriptions and other charges that come back on their own ----
  const subs = subscriptionAnalysis(d, asOf)
  if (subs.count >= 3 && subs.monthly >= 30) {
    const keys = new Set([...recActive(d).filter(r => r.kind === 'subscription').map(r => merchantKey(r.payee || r.name)), ...subs.detectedUnknown.map(x => x.key)])
    const rows = purchases.filter(t => keys.has(merchantKey(t.payee))); const share = h.income > 0 ? subs.monthly / h.income : null
    out.push({ id: 'subscriptions', kind: 'subscriptions', severity: share != null && share > 0.08 ? 'warn' : 'info', title: `${plural(subs.count, 'subscription')} and repeating charges: ${fmtMoney(subs.monthly)} a month`,
      why: `${fmtMoney(subs.annual)} a year${share != null ? `, ${Math.round(share * 100)}% of your income` : ''}. The largest: ${list(subs.items.slice(0, 3).map(i => `${i.name} (${fmtMoney(i.monthly)} a month)`))}.${subs.detectedUnknown.length ? ` ${plural(subs.detectedUnknown.length, 'repeating charge')} found in the ledger ${subs.detectedUnknown.length === 1 ? 'is' : 'are'} not in Bills yet.` : ''}`,
      action: 'Go down the list below and cancel what you would not sign up for again today. Each one is that amount back every month.', impact: subs.annual, impactLabel: `${fmtMoney(subs.annual)} a year in all`, drill: rows.length ? idsOf(rows.map(t => t.id)) : null, count: rows.length, link: { to: '/bills', label: 'Bills & Subscriptions' } })
  }

  // ---- pay-later plans ----
  const later = inW.filter(t => t.kind !== 'income' && (LATER_RX.test(text(t)) || acct(t.to_account_id)?.kind === 'bnpl'))
  if (later.length >= 2) {
    const names = [...new Set(later.map(t => (text(t).match(LATER_RX)?.[1] || acct(t.to_account_id)?.name || 'pay-later plan').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())))]; const total = round2(sum(later.map(t => t.amount)))
    out.push({ id: 'pay_later', kind: 'pay_later', severity: names.length >= 2 ? 'warn' : 'info', title: `${plural(later.length, 'pay-later payment')} to ${plural(names.length, 'lender')}: ${fmtMoney(total)} in ${windowWords}`,
      why: `${list(names.slice(0, 4))}. About ${fmtMoney(total / daysOn * 30.4)} a month is spoken for before the month starts.`,
      action: 'Pay-later plans are easy to stack and hard to see. Add each open plan to Bills so the forecast counts it, and finish the smallest before starting another.', impact: total, impactLabel: '', drill: idsOf(later.map(t => t.id)), count: later.length, link: { to: '/bills', label: 'Bills & Subscriptions' } })
  }

  // ---- purchases with no category ----
  // counted: purchases only. The drill-down names those transactions, so a refund with no category is not mixed into the list.
  const ul = drillLines(d, { from, to: asOf, category: 'Uncategorized' }).filter(l => l.amount > 0); const ut = round2(sum(ul.map(l => l.amount))); const uncat: DrillFilter = { from, to: asOf, category: 'Uncategorized', ids: lineIds(ul) }
  if (ul.length >= 3 || ut >= 100) out.push({ id: 'uncategorized', kind: 'uncategorized', severity: 'info', title: `${plural(lineIds(ul).length, 'purchase')} (${fmtMoney(ut)}) ${lineIds(ul).length === 1 ? 'has' : 'have'} no category`,
    why: `They are in your spending total for ${windowWords} but in no budget line, so the budget reads better than the month really was.`, action: 'File them in one pass: the review screen suggests a category for each, and remembers your answer for next time.', impact: ut, impactLabel: '', drill: uncat, count: lineIds(ul).length, link: { to: '/transactions?review=1', label: 'Review uncategorized' } })

  // ---- charged twice ----
  for (const c of doubleCharges(d, asOf, INSIGHT_DAYS).slice(0, 3)) out.push({ id: `double_charge:${c.a.id}:${c.b.id}`, kind: 'double_charge', severity: 'warn', title: `${label(c.a)} charged ${fm2(c.a.amount)} twice`,
    why: c.days === 0 ? `Both on ${fmtD(c.a.date)}, in ${acctName(c.a.account_id)}.` : `On ${fmtD(c.a.date)} and ${fmtD(c.b.date)}, in ${acctName(c.a.account_id)}.`,
    action: 'If you made one purchase, ask the merchant to refund the other. If both are right, press "Not a duplicate" and it is not listed again.', impact: c.a.amount, impactLabel: `${fm2(c.a.amount)} back if it was charged in error`, drill: idsOf([c.a.id, c.b.id]), count: 2, fix: { kind: 'not_duplicate', ids: [c.a.id, c.b.id] } })

  // ---- typed or marked paid, never seen at the bank ----
  const unc = unconfirmedEntries(d, asOf)
  if (unc.length) { const total = round2(sum(unc.map(u => u.txn.amount))), twice = unc.filter(u => u.candidates.some(c => c.exact)).length
    out.push({ id: 'unconfirmed', kind: 'unconfirmed', severity: 'warn', title: `${plural(unc.length, 'payment')} you recorded ${unc.length === 1 ? 'has' : 'have'} no bank record behind ${unc.length === 1 ? 'it' : 'them'}`,
      why: `${fm2(total)} typed, taken from email or marked paid.${twice ? ` For ${twice} of them the bank shows what looks like the same payment as its own row, so it may be counted twice.` : ''}${unc.length > twice ? ` ${twice ? 'The rest were' : unc.length === 1 ? 'It was' : 'They were'} never seen at the bank — paid from another account, or not paid.` : ''}`,
      action: 'Open the review and settle each one: link it to its bank row, correct it, or keep it as recorded.', impact: total, impactLabel: `${fmtMoney(total)} to confirm`, drill: idsOf(unc.map(u => u.txn.id), addDays(asOf, -180)), count: unc.length, link: { to: '/transactions?dups=1', label: 'Review' } }) }

  // ---- your own money, counted as income and as spending ----
  // The duplicate engine pairs the two bank rows of a move between your own accounts unless either was marked "two different transactions".
  // Marked rows are looked at again here, by the engine's own rule, because a marked pair is counted on both sides for good.
  const since = addDays(asOf, -180); const cand = liveTx.filter(t => t.date >= since); const marked = new Set(cand.filter(t => t.dedupe_ok).map(t => t.id))
  if (marked.size) {
    const pairs = transferPairs(cand.map(t => (t.dedupe_ok ? { ...t, dedupe_ok: false } : t)) as unknown as DTxn[], d.accounts, d.off ? { rows: d.off.transactions as unknown as DTxn[], accounts: d.off.accounts } : null).filter(p => marked.has(p.out) || marked.has(p.into))
    const byId = new Map(cand.map(t => [t.id, t]))
    for (const p of pairs.slice(0, 3)) { const o = byId.get(p.out)!, i = byId.get(p.into)!
      out.push({ id: `own_transfer:${p.out}:${p.into}`, kind: 'own_transfer', severity: 'warn', title: `${fm2(o.amount)} moved between your own accounts is counted as spending and as income`,
        why: `It left ${acctName(o.account_id)} on ${fmtD(o.date)} and arrived in ${acctName(i.account_id)}${o.date === i.date ? ' the same day' : ` on ${fmtD(i.date)}`}. The two rows were marked as separate transactions, so one adds to spending and the other to income.`,
        action: 'If this was you moving your own money, count it as one transfer — then it is neither income nor spending. It can be undone in Transactions → Duplicates.', impact: o.amount, impactLabel: `${fm2(o.amount)} too much on both sides`, drill: idsOf([o.id, i.id], since), count: 2, fix: { kind: 'one_transfer', out: p.out, into: p.into, to: p.to } }) }
  }
  const checks = moneyChecks(d, s); const cs = checkSummary(checks)
  if (cs.n) out.push({ id: 'money_check', kind: 'money_check', severity: cs.income + cs.spending >= 500 ? 'warn' : 'info', title: `${plural(cs.n, 'movement')} of money may be counted as income or spending by mistake`,
    why: `${fmtMoney(cs.income)} of income and ${fmtMoney(cs.spending)} of spending read as money moving between accounts or people, not money earned or spent.`, action: 'Answer each one in the money check. It is one press each, and it corrects every total in the app.', impact: round2(cs.income + cs.spending), impactLabel: `${fmtMoney(cs.income + cs.spending)} in question`,
    drill: idsOf([...new Set(checks.flatMap(c => c.rows.map(r => r.id)))], addDays(asOf, -400)), count: cs.rows, link: { to: '/transactions?check=1', label: 'Check money in and out' } })

  // ---- savings that came straight back ----
  const isSav = (id?: string | null) => acct(id)?.kind === 'savings'; const moves = inW.filter(t => t.kind === 'transfer' && t.account_id && t.to_account_id)
  const intoSav = moves.filter(t => isSav(t.to_account_id) && !isSav(t.account_id)), outSav = moves.filter(t => isSav(t.account_id) && !isSav(t.to_account_id) && acct(t.to_account_id)?.kind === 'checking')
  const sin = round2(sum(intoSav.map(t => t.amount))), sout = round2(sum(outSav.map(t => t.amount)))
  if (sin >= 100 && sout >= sin * 0.5) out.push({ id: 'savings_back_out', kind: 'savings_back_out', severity: 'info', title: `${fmtMoney(sout)} came back out of savings, against ${fmtMoney(sin)} put in`,
    why: sin >= sout ? `Over ${windowWords} savings kept ${fmtMoney(sin - sout)}.` : `Over ${windowWords} savings went down by ${fmtMoney(sout - sin)}.`, action: 'Money that comes straight back means checking is running too lean. Move a smaller amount you can leave alone, and let checking hold a cushion first.', impact: sout, impactLabel: '', drill: idsOf([...intoSav, ...outSav].map(t => t.id)), count: intoSav.length + outSav.length, link: { to: '/goals', label: 'Goals' } })

  // ---- the same thing listed as two accounts ----
  const groups = new Map<string, typeof d.accounts>(); for (const a of d.accounts) { if (a.status !== 'Active' || !a.include_in_net_worth || !(Math.abs(Number(a.balance)) > 0)) continue; const k = `${a.kind}|${a.name.toLowerCase().replace(/\s+/g, ' ').trim()}|${a.last4 || ''}`; const g = groups.get(k); if (g) g.push(a); else groups.set(k, [a]) }
  for (const g of groups.values()) { if (g.length < 2) continue; const small = Math.min(...g.map(a => Math.abs(Number(a.balance))))
    out.push({ id: 'same_account_twice:' + g.map(a => a.id).sort().join(':'), kind: 'same_account_twice', severity: 'warn', title: `${g.length === 2 ? 'Two' : g.length} accounts are both named "${g[0].name}"`,
      why: `Together they put ${fmtMoney(sum(g.map(a => Math.abs(Number(a.balance)))))} into your net worth. If they are the same thing, ${fmtMoney(small)} is counted twice.`, action: 'Open Accounts and merge them — or rename one if they really are two.', impact: small, impactLabel: `${fmtMoney(small)} possibly counted twice`, drill: null, count: 0, link: { to: '/accounts', label: 'Accounts' } }) }

  // ---- a bank that stopped sending ----
  const onFeed = new Set(liveTx.filter(t => origin(t as unknown as DTxn) === 'bank').map(t => t.account_id || t.to_account_id))   // only accounts the bank feed reports on: a figure typed at a reconciliation is not a feed
  const fed = d.accounts.filter(a => a.status === 'Active' && a.bank_balance != null && a.bank_balance_as_of && onFeed.has(a.id)); const newest = fed.map(a => a.bank_balance_as_of as string).sort().pop()
  const stopped = newest ? fed.filter(a => diffDays(asOf, a.bank_balance_as_of as string) >= 5 && diffDays(newest, a.bank_balance_as_of as string) >= 4) : []
  if (stopped.length && fed.length > stopped.length) { const when = stopped.map(a => a.bank_balance_as_of as string).sort()[0]
    out.push({ id: 'feed_stopped:' + when, kind: 'feed_stopped', severity: 'warn', title: `${plural(stopped.length, 'account')} stopped updating from the bank on ${fmtD(when)}`,
      why: `${list(stopped.slice(0, 4).map(a => a.name))}${stopped.length > 4 ? ' and others' : ''}. Your other accounts are current, so anything spent or received on ${stopped.length === 1 ? 'this one' : 'these'} since then is missing from every figure here.`, action: 'Open Connections and sign in to that bank again — a bank asks for this every so often.', impact: 0, impactLabel: '', drill: null, count: 0, link: { to: '/connections', label: 'Connections' } }) }

  // the button says how many lines the panel will list — counted by the panel's own rule (a split transaction is a line per slice there), so the two always agree
  for (const i of out) if (i.drill) { i.count = drillLines(d, i.drill).length; if (!i.count) i.drill = null }
  return out.sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.impact - a.impact)
}
