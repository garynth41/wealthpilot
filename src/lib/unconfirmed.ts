// Entries the bank never confirmed (0.40.0).
//
// The duplicate engine (lib/dedupe.ts) compares rows of the same kind, the same amount and at most four days apart. Three things slip past
// that, and each one ends with a payment counted twice or counted with nothing behind it:
//   1. a card or loan payment typed (or marked paid) as a TRANSFER to the card, when the bank shows it as a plain payment out of checking
//      and the card itself has no bank feed — a transfer and an expense are never compared;
//   2. a typed entry whose bank row posted more than four days away, or under a name nothing like the one typed (the card's issuer);
//   3. a typed entry the bank never showed at all — paid from another account, cancelled, or entered twice by mistake.
// This file finds them. `confirmPlan` is the narrow part that is safe to do without asking (case 1, to the cent, a few days apart, and the
// bank row names the card); `unconfirmedEntries` is everything else, for the household to decide in the Duplicates review.
// Client-only on purpose: lib/dedupe.ts is carried byte for byte by the bank-sync function and is not changed here.
import type { Account, Data, Transaction } from '../app/data/types'
import { keeperPatch, namesAccount, nearAmount, origin, payeeSimilarity, MAX_GAP_DAYS, type DTxn } from './dedupe'
import { LIABILITY_KINDS } from './reconcile'
import { addDays, diffDays, today } from './dates'

const D = (t: Transaction) => t as unknown as DTxn
const cents = (t: Pick<Transaction, 'amount'>) => Math.round(Number(t.amount) * 100)
const live = (t: Transaction) => !t.duplicate_of && t.status !== 'void'
const typed = (t: Transaction) => origin(D(t)) === 'typed'
/** A typed entry is given this many days to show at the bank before it is asked about. */
export const WAIT_DAYS = 7
/** A bank row this many days either side of the entry can be offered as "the same payment". */
export const LOOK_DAYS = 12
/** Entries older than this are history: not asked about. */
export const HISTORY_DAYS = 180

/** The stretch each account's bank feed (or statement files) covers: account id → the dates of its first and latest bank row. An account
 *  with no entry here has no bank rows at all, so nothing typed on it can be "missing from the bank" — and neither can anything typed
 *  before the first bank row (history from before the bank was connected). */
export function feedSpan(d: Pick<Data, 'transactions'>): Map<string, { from: string; to: string }> {
  const m = new Map<string, { from: string; to: string }>()
  for (const t of d.transactions) { if (!live(t) || typed(t)) continue; const a = t.account_id || t.to_account_id; if (!a) continue; const s = m.get(a); if (!s) m.set(a, { from: t.date, to: t.date }); else { if (t.date < s.from) s.from = t.date; if (t.date > s.to) s.to = t.date } }
  return m
}
/** How far each account's bank feed runs: account id → the date of its latest bank row. */
export const feedThrough = (d: Pick<Data, 'transactions'>): Map<string, string> => new Map([...feedSpan(d)].map(([k, v]) => [k, v.to]))

export interface BankCandidate {
  txn: Transaction
  /** days from the entry to the bank row: negative = the bank row is earlier */
  days: number
  exact: boolean; sameAccount: boolean; score: number
  /** why it is offered, in plain words */
  why: string
}
export interface UnconfirmedEntry {
  txn: Transaction
  /** the account the money was recorded as leaving; null when the entry names none */
  account: Account | null
  /** days since the entry's date */
  age: number
  /** how far that account's bank feed runs; null when the entry has no account */
  feedTo: string | null
  /** the bank rows it could be, best first (at most three) */
  candidates: BankCandidate[]
}

/** What the kept bank row takes over when a typed entry is linked to it: the links it is missing (category, bill, goal) and — when the
 *  typed entry was a payment or a move to an account that has no bank rows of its own — that it is a transfer to that account, exactly
 *  as a paired card payment is (lib/dedupe.ts paymentPairs). When the other account IS fed by the bank the row is left the expense it
 *  arrived as: the engine pairs it with the card's own row when that arrives, and it can only pair an expense. */
export function confirmPatch(d: Pick<Data, 'accounts' | 'transactions'>, entry: Transaction, bank: Transaction, feeds = feedThrough(d)): Partial<Transaction> {
  const p = keeperPatch(D(bank), [D(entry)]) as Partial<Transaction>
  const to = entry.kind === 'transfer' && entry.to_account_id ? d.accounts.find(a => a.id === entry.to_account_id) : undefined
  if (to && bank.kind === 'expense' && bank.account_id && bank.account_id !== to.id && !feeds.has(to.id)) { p.kind = 'transfer'; p.to_account_id = to.id }
  return p
}

function candidatesFor(d: Data, e: Transaction, banks: Transaction[], claimed: Set<string>): BankCandidate[] {
  const to = e.kind === 'transfer' && e.to_account_id ? d.accounts.find(a => a.id === e.to_account_id) : undefined
  const nameOf = (id?: string | null) => d.accounts.find(a => a.id === id)?.name || 'another account'
  const out: BankCandidate[] = []
  for (const b of banks) {
    // a bank row marked "not a duplicate" in some other pairing can still be offered here — the household decides; only the automatic pass leaves it alone
    if (claimed.has(b.id) || !b.account_id || (b.kind !== 'expense' && b.kind !== 'transfer')) continue
    if (to && b.account_id === to.id) continue   // the card's own side of the payment is not money leaving the paying account
    const days = diffDays(b.date, e.date); if (Math.abs(days) > LOOK_DAYS) continue
    // a close amount is offered for a plain purchase only. A payment onto another account already moved that account's balance by the
    // amount typed, so it is linked to the cent or not at all — correct the entry's amount first and it is offered.
    const exact = cents(b) === cents(e); const near = !exact && e.kind === 'expense' && nearAmount(Number(b.amount), Number(e.amount))
    if (!exact && !near) continue
    const sameAccount = !!e.account_id && b.account_id === e.account_id
    const sim = Math.max(payeeSimilarity(e.payee, b.payee) ?? 0, to && namesAccount(D(b), to) ? 1 : 0)
    // a different amount needs the name to agree; a different account needs the amount to the cent, and the name to agree unless the entry names no account at all
    if (near && (sim < 0.5 || !sameAccount)) continue
    if (!sameAccount && e.account_id && sim < 0.5) continue
    const when = days === 0 ? 'the same day' : `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ${days > 0 ? 'later' : 'earlier'}`
    const why = `${exact ? 'the same amount' : 'a close amount'}, ${when}${sameAccount ? '' : `, in ${nameOf(b.account_id)}`}${sim >= 0.5 ? ', and the name matches' : ''}`
    out.push({ txn: b, days, exact, sameAccount, score: (exact ? 50 : 20) + (sameAccount ? 15 : 0) + Math.max(0, 15 - Math.abs(days)) + Math.round(sim * 20), why })
  }
  return out.sort((x, y) => y.score - x.score || Math.abs(x.days) - Math.abs(y.days)).slice(0, 3)
}

/** Payments and transfers out that the household typed, got from email or marked paid, which no bank row stands behind. An entry is
 *  listed once its account's bank feed has run WAIT_DAYS past it without showing it — or straight away when the bank already shows the
 *  same amount in that account as a separate row (which means it is being counted twice). Not listed: entries on an account with no bank
 *  rows or dated before its first bank row, reconciled entries, balance adjustments, anything marked "keep as recorded" (dedupe_ok), and history older than HISTORY_DAYS. */
export function unconfirmedEntries(d: Data, asOf = today()): UnconfirmedEntry[] {
  const span = feedSpan(d); if (!span.size) return []
  const newest = [...span.values()].map(s => s.to).sort().pop() || asOf, earliest = [...span.values()].map(s => s.from).sort()[0]; const oldest = addDays(asOf, -HISTORY_DAYS)
  const banks = d.transactions.filter(t => live(t) && !typed(t))
  // a bank row that already took in a typed copy is spoken for
  const claimed = new Set(d.duplicates.filter(x => x.duplicate_of && typed(x)).map(x => x.duplicate_of as string))
  const out: UnconfirmedEntry[] = []
  for (const t of d.transactions) {
    if (!live(t) || !typed(t) || t.dedupe_ok || t.reconciliation_id || t.source === 'adjustment' || !(Number(t.amount) > 0) || t.date < oldest || t.date > asOf) continue
    if (t.kind !== 'expense' && !(t.kind === 'transfer' && t.account_id)) continue
    const sp = t.account_id ? span.get(t.account_id) : undefined; const feedTo = sp?.to || null
    if (t.account_id ? !sp || t.date < sp.from : t.date < earliest) continue   // nothing from the bank on this account, or not yet when this was entered: nothing to compare with
    const candidates = candidatesFor(d, t, banks, claimed)
    const waited = (feedTo || newest) >= addDays(t.date, WAIT_DAYS)
    if (!waited && !candidates.some(c => c.exact && (c.sameAccount || !t.account_id))) continue
    out.push({ txn: t, account: d.accounts.find(a => a.id === t.account_id) || null, age: diffDays(asOf, t.date), feedTo, candidates })
  }
  return out.sort((a, b) => b.txn.date.localeCompare(a.txn.date) || b.txn.amount - a.txn.amount)
}

export interface Confirm { keeper: string; dup: string; patch: Partial<Transaction>; reason: string }
/** The links that are safe without asking: a payment typed as a transfer from an account onto a card or loan that has no bank rows of its
 *  own, and ONE bank payment out of that same account for the same amount to the cent within MAX_GAP_DAYS whose description names the
 *  card or reads like the entry's own payee — each the other's only candidate. A card the bank does feed is left to the engine, which
 *  pairs the two bank rows of the payment itself and then takes in the typed copy. The bank row is kept and becomes the transfer; the typed copy is hidden and can be restored from the
 *  Duplicates review like any other merge. */
export function confirmPlan(d: Data): Confirm[] {
  const feeds = feedThrough(d)
  const claimed = new Set(d.duplicates.filter(x => x.duplicate_of && typed(x)).map(x => x.duplicate_of as string))
  const entries = d.transactions.filter(t => live(t) && typed(t) && !t.dedupe_ok && !t.reconciliation_id && t.kind === 'transfer' && !!t.account_id && !!t.to_account_id && Number(t.amount) > 0)
  const banks = d.transactions.filter(t => live(t) && !typed(t) && !t.dedupe_ok && !claimed.has(t.id) && t.kind === 'expense' && !!t.account_id && Number(t.amount) > 0)
  const byCents = new Map<string, Transaction[]>(); for (const b of banks) { const k = `${b.account_id}|${cents(b)}`; const a = byCents.get(k); if (a) a.push(b); else byCents.set(k, [b]) }
  const forEntry = new Map<string, string[]>(), forBank = new Map<string, string[]>()
  for (const e of entries) {
    const to = d.accounts.find(a => a.id === e.to_account_id); if (!to || !LIABILITY_KINDS.includes(to.kind) || feeds.has(to.id)) continue
    for (const b of byCents.get(`${e.account_id}|${cents(e)}`) || []) {
      if (Math.abs(diffDays(b.date, e.date)) > MAX_GAP_DAYS) continue
      if (!namesAccount(D(b), to) && (payeeSimilarity(e.payee, b.payee) ?? 0) < 0.5) continue
      forEntry.set(e.id, [...(forEntry.get(e.id) || []), b.id]); forBank.set(b.id, [...(forBank.get(b.id) || []), e.id])
    }
  }
  const out: Confirm[] = []
  for (const e of entries) {
    const bs = forEntry.get(e.id) || []; if (bs.length !== 1 || (forBank.get(bs[0]) || []).length !== 1) continue
    const b = banks.find(x => x.id === bs[0])!; const days = Math.abs(diffDays(b.date, e.date))
    out.push({ keeper: b.id, dup: e.id, patch: confirmPatch(d, e, b, feeds), reason: `payment recorded by hand and the same amount at the bank ${days === 0 ? 'the same day' : `${days} day${days === 1 ? '' : 's'} apart`}` })
  }
  return out
}
