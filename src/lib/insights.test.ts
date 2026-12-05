// Insights, the entries the bank never confirmed, charged-twice detection and the id drill-down (0.40.0).
import { describe, it, expect, beforeAll } from 'vitest'
import { setToday, addDays } from './dates'
import { demoSeed } from '../app/data/demoSeed'
import { SETTINGS_DEFAULTS, type Account, type Data, type Transaction } from '../app/data/types'
import { buildInsights, visibleInsights, hideInsight, INSIGHT_DAYS } from './insights'
import { unconfirmedEntries, confirmPlan, confirmPatch, feedThrough, feedSpan, WAIT_DAYS } from './unconfirmed'
import { doubleCharges, feeKind, healthIndicators, movedNotCharged, wasteDetection } from './intelligence'
import { drillLines, summarize } from './drill'
import { planDedupe, type DTxn } from './dedupe'

const T0 = '2026-12-05'
beforeAll(() => setToday(T0))
const base = demoSeed().data
const cat = (name: string) => base.categories.find(c => c.name === name)!
const acct = (id: string, name: string, kind: Account['kind'], over: Partial<Account> = {}): Account => ({ ...base.accounts[0], id, name, kind, institution: null, last4: null, balance: 1000, bank_balance: null, bank_balance_as_of: null, include_in_cash: kind === 'checking' || kind === 'savings', include_in_net_worth: true, status: 'Active', ...over } as Account)
const ACCOUNTS = [acct('chk', 'Everyday Checking', 'checking'), acct('sav', 'Rainy Day Savings', 'savings'), acct('card', 'Summit Card', 'credit_card'), acct('card2', 'Harbor Card', 'credit_card')]
let n = 0
const tx = (over: Partial<Transaction>): Transaction => ({ id: over.id || `x${++n}`, household_id: 'h', date: '2026-11-10', kind: 'expense', amount: 10, account_id: 'chk', to_account_id: null, category_id: null, payee: 'X', memo: null, tags: [], status: 'cleared', source: 'manual', exclude_from_budget: false, ...over } as Transaction)
/** a row from the bank feed */
const bank = (over: Partial<Transaction>) => tx({ source: 'import', external_id: 'sfin:' + (over.id || `b${++n}`), ...over })
const world = (transactions: Transaction[], over: Partial<Data> = {}): Data => ({ ...base, accounts: ACCOUNTS, transactions, duplicates: [], splits: [], recurring: [], off: undefined, ...over })
const S = { ...SETTINGS_DEFAULTS }
const kinds = (d: Data) => buildInsights(d, S, T0).map(i => i.kind)
const one = (d: Data, kind: string) => buildInsights(d, S, T0).find(i => i.kind === kind)!
/** three months of pay and rent so the monthly figures have something to stand on */
const months = (): Transaction[] => ['2026-08', '2026-09', '2026-10', '2026-11'].flatMap(m => [bank({ date: m + '-01', kind: 'income', amount: 4000, payee: 'ACME PAYROLL', category_id: cat('Paycheck')?.id ?? null }), bank({ date: m + '-03', amount: 1500, payee: 'LANDLORD LLC', category_id: cat('Rent / mortgage').id })])

describe('charged twice', () => {
  it('lists the same merchant and amount twice on one day, and a larger amount up to two days apart', () => {
    const d = world([bank({ id: 'a', date: '2026-11-10', payee: 'HULU', amount: 17.99 }), bank({ id: 'b', date: '2026-11-10', payee: 'HULU', amount: 17.99 }), bank({ id: 'c', date: '2026-11-12', payee: 'Shell', amount: 45.1 }), bank({ id: 'e', date: '2026-11-14', payee: 'SHELL', amount: 45.1 })])
    expect(doubleCharges(d, T0).map(c => [c.a.id, c.b.id])).toEqual([['c', 'e'], ['a', 'b']])
  })
  it('does not list a routine: the same reload every few days, or a small charge on consecutive days', () => {
    const reloads = ['2026-11-03', '2026-11-03', '2026-11-08', '2026-11-12', '2026-11-19'].map(date => bank({ date, payee: 'COFFEE HOUSE RELOAD', amount: 15 }))
    const d = world([...reloads, bank({ date: '2026-11-20', payee: 'MEAL DELIVERY', amount: 18 }), bank({ date: '2026-11-21', payee: 'MEAL DELIVERY', amount: 18 })])
    expect(doubleCharges(d, T0)).toHaveLength(0)
    expect(wasteDetection(d, T0).filter(w => w.kind === 'duplicate')).toHaveLength(0)
  })
  it('lists a monthly subscription billed twice in one month', () => {
    const d = world([bank({ date: '2026-09-05', payee: 'NETFLIX', amount: 15.49 }), bank({ date: '2026-10-05', payee: 'NETFLIX', amount: 15.49 }), bank({ id: 'n1', date: '2026-11-05', payee: 'NETFLIX', amount: 15.49 }), bank({ id: 'n2', date: '2026-11-05', payee: 'NETFLIX', amount: 15.49 })])
    expect(doubleCharges(d, T0).map(c => [c.a.id, c.b.id])).toEqual([['n1', 'n2']])
  })
  it('reads the days before the window as neighbours, so a routine cut by the window edge is still a routine', () => {
    const d = world(['2026-09-04', '2026-09-06', '2026-09-08'].map(date => bank({ date, payee: 'CAR WASH', amount: 30 })))   // the window opens Sep 6
    expect(doubleCharges(d, T0)).toHaveLength(0)
    expect(doubleCharges(world([bank({ date: '2026-09-03', payee: 'CAR WASH', amount: 30 }), bank({ date: '2026-09-04', payee: 'CAR WASH', amount: 30 })]), T0)).toHaveLength(0)   // a pair wholly before the window is not reported
  })
  it('is never listed again once marked not a duplicate, and only within one account', () => {
    const d = world([bank({ date: '2026-11-10', payee: 'HULU', amount: 17.99, dedupe_ok: true }), bank({ date: '2026-11-10', payee: 'HULU', amount: 17.99, dedupe_ok: true }), bank({ date: '2026-11-11', payee: 'TARGET', amount: 60 }), bank({ date: '2026-11-11', payee: 'TARGET', amount: 60, account_id: 'card' })])
    expect(doubleCharges(d, T0)).toHaveLength(0)
  })
})

describe('what counts as a fee', () => {
  it('a maintenance fee and a late fee are; home maintenance and overdraft cover moving your own money are not', () => {
    const d = world([])
    expect(feeKind(d, tx({ payee: 'MONTHLY MAINTENANCE FEE' }))).toBe('fee'); expect(feeKind(d, tx({ payee: 'CARD SERVICES', memo: 'Late fee' }))).toBe('late')
    expect(feeKind(d, tx({ payee: 'HARDWARE STORE #123', category_id: cat('Home maintenance')?.id ?? null }))).toBeNull()
    expect(feeKind(d, tx({ payee: 'OVERDRAFT PROTECTION TRANSFER FROM SAV 1111' }))).toBeNull(); expect(feeKind(d, tx({ payee: 'OVERDRAFT PROTECTION TRANSFER FEE' }))).toBe('fee')
  })
})

describe('fees: a charge that mentions a transfer is still a charge', () => {
  it('keeps a service charge, drops plain overdraft cover — in the health scores too', () => {
    const d = world([]); expect(feeKind(d, tx({ payee: 'WIRE TRANSFER SERVICE CHARGE' }))).toBe('fee'); expect(movedNotCharged('OVERDRAFT PROTECTION TRANSFER FROM SAV 1111')).toBe(true); expect(movedNotCharged('ONLINE TRANSFER FEE')).toBe(false)
    const withCover = world([...months(), bank({ date: '2026-10-10', payee: 'OVERDRAFT PROTECTION TRANSFER FROM SAV 1111', amount: 200 })])
    expect(healthIndicators(withCover, S, 3, T0).notes.join(' ')).not.toMatch(/fees/)
    expect(healthIndicators(world([...months(), bank({ date: '2026-10-10', payee: 'OVERDRAFT ITEM FEE', amount: 15 })]), S, 3, T0).notes.join(' ')).toMatch(/15\.00 went to fees/)
  })
})

describe('a drill-down by id', () => {
  it('lists exactly the transactions asked for: purchases out, deposits back, payments at their amount and not re-filed', () => {
    const d = world([bank({ id: 'p', amount: 30, payee: 'FEE', category_id: cat('Groceries').id }), bank({ id: 'i', kind: 'income', amount: 12, payee: 'RETURN OF POSTED ITEM' }), bank({ id: 'm', kind: 'transfer', amount: 50, to_account_id: 'card', payee: 'SUMMIT CARD' }), bank({ id: 'other', amount: 99 }), bank({ id: 'v', amount: 5, status: 'void' })])
    const ls = drillLines(d, { from: '2099-01-01', to: '2099-01-02', ids: ['p', 'i', 'm', 'v', 'gone'] })   // the dates are not applied
    expect(ls.map(l => l.txn.id).sort()).toEqual(['i', 'm', 'p'])
    expect(ls.find(l => l.txn.id === 'i')!.amount).toBe(-12); expect(ls.find(l => l.txn.id === 'i')!.fixed).toBe('money in'); expect(ls.find(l => l.txn.id === 'm')!.fixed).toBe('card payment'); expect(ls.find(l => l.txn.id === 'p')!.fixed).toBeUndefined()
    expect(summarize(d, ls).total).toBe(68)
  })
})

describe('entries the bank never confirmed', () => {
  const feed = [bank({ date: '2026-08-04', payee: 'KROGER', amount: 31 }), bank({ date: '2026-12-04', payee: 'KROGER', amount: 33 })]   // the checking feed runs from Aug 4 to Dec 4
  it('knows how far each account is fed', () => { const f = feedThrough(world([...feed, tx({ account_id: 'card', date: '2026-12-05' })])); expect(f.get('chk')).toBe('2026-12-04'); expect(f.has('card')).toBe(false); expect(feedSpan(world(feed)).get('chk')).toEqual({ from: '2026-08-04', to: '2026-12-04' }) })
  it('lists a typed payment once the bank has run a week past it without showing it', () => {
    const d = world([...feed, tx({ id: 'old', date: '2026-11-20', payee: 'Cable Co', amount: 82.4 }), tx({ id: 'new', date: addDays('2026-12-04', -(WAIT_DAYS - 1)), payee: 'Water', amount: 40.1 }), tx({ id: 'cardside', date: '2026-11-01', account_id: 'card', payee: 'Typed on an unfed card', amount: 9 }), tx({ id: 'before', date: '2026-07-20', payee: 'Typed before the bank was connected', amount: 80 })])
    const u = unconfirmedEntries(d, T0); expect(u.map(x => x.txn.id)).toEqual(['old']); expect(u[0].candidates).toHaveLength(0); expect(u[0].feedTo).toBe('2026-12-04'); expect(u[0].account?.id).toBe('chk')
  })
  it('offers the bank row it could be — straight away when the amount is the same in the same account', () => {
    const d = world([...feed, bank({ id: 'b1', date: '2026-11-17', payee: 'NORTHWIND CREDIT', amount: 5 }), tx({ id: 'e1', date: '2026-11-08', kind: 'transfer', to_account_id: 'card2', payee: 'Harbor Card', amount: 5 }),
      bank({ id: 'b2', date: '2026-12-03', payee: 'CABLE CO 800-555', amount: 84.99 }), tx({ id: 'e2', date: '2026-12-02', payee: 'Cable Co', amount: 82.4 }), tx({ id: 'e3', date: '2026-12-03', payee: 'Unrelated', amount: 77 })])
    const u = unconfirmedEntries(d, T0); const by = new Map(u.map(x => [x.txn.id, x]))
    expect(by.get('e1')!.candidates.map(c => c.txn.id)).toEqual(['b1']); expect(unconfirmedEntries({ ...d, transactions: d.transactions.map(t => (t.id === 'b1' ? { ...t, dedupe_ok: true } : t)) }, T0).find(x => x.txn.id === 'e1')!.candidates).toHaveLength(1)   // a marked bank row is still offered for a decision
    expect(by.get('e1')!.candidates[0].why).toContain('9 days later')
    expect(by.has('e2')).toBe(false); expect(by.has('e3')).toBe(false)   // a close amount is offered only once the entry has waited; neither has
    const later = unconfirmedEntries({ ...d, transactions: [...d.transactions, bank({ date: '2026-12-12', payee: 'KROGER', amount: 1 })] }, '2026-12-12')
    expect(later.find(x => x.txn.id === 'e2')!.candidates.map(c => [c.txn.id, c.exact])).toEqual([['b2', false]])
  })
  it('leaves alone what was kept as recorded, reconciled, adjusted, deposited, or already linked', () => {
    const d = world([...feed, tx({ date: '2026-11-01', dedupe_ok: true }), tx({ date: '2026-11-01', reconciliation_id: 'r1' }), tx({ date: '2026-11-01', source: 'adjustment' }), tx({ date: '2026-11-01', kind: 'income' }), tx({ date: '2026-11-01', status: 'void' }),
      bank({ id: 'taken', date: '2026-11-02', payee: 'PINE CARD', amount: 27 }), tx({ id: 'second', date: '2026-11-03', payee: 'Pine Card', amount: 27 })],
      { duplicates: [tx({ id: 'first', date: '2026-11-02', payee: 'Pine Card', amount: 27, duplicate_of: 'taken' })] })
    const u = unconfirmedEntries(d, T0); expect(u.map(x => x.txn.id)).toEqual(['second']); expect(u[0].candidates).toHaveLength(0)   // the bank row already took in a typed copy
  })
  it('links a card payment typed as a transfer to the bank payment that names the card — the bank row becomes the transfer', () => {
    const e = tx({ id: 'e', date: '2026-12-01', kind: 'transfer', to_account_id: 'card', payee: 'Summit Card', amount: 300, category_id: cat('Groceries').id })
    const b = bank({ id: 'b', date: '2026-11-30', payee: 'SUMMIT CARD PAYMENT', amount: 300 })
    const d = world([e, b])
    expect(planDedupe(d.transactions as unknown as DTxn[], d.accounts).auto).toHaveLength(0)   // the duplicate engine never compares a transfer with an expense
    const plan = confirmPlan(d); expect(plan).toHaveLength(1); expect(plan[0].keeper).toBe('b'); expect(plan[0].dup).toBe('e')
    expect(plan[0].patch).toMatchObject({ kind: 'transfer', to_account_id: 'card', category_id: cat('Groceries').id })
  })
  it('does not link on its own when it cannot be sure: two candidates, too far apart, a stranger, or marked', () => {
    const e = (over: Partial<Transaction> = {}) => tx({ id: 'e', date: '2026-12-01', kind: 'transfer', to_account_id: 'card', payee: 'Summit Card', amount: 300, ...over })
    const b = (over: Partial<Transaction> = {}) => bank({ date: '2026-11-30', payee: 'SUMMIT CARD PAYMENT', amount: 300, ...over })
    expect(confirmPlan(world([e(), b(), b({ date: '2026-12-02' })]))).toHaveLength(0)
    expect(confirmPlan(world([e(), b({ date: '2026-11-20' })]))).toHaveLength(0)
    expect(confirmPlan(world([e(), b({ payee: 'ZELLE TO JORDAN' })]))).toHaveLength(0)
    expect(confirmPlan(world([e({ dedupe_ok: true }), b()]))).toHaveLength(0)
    expect(confirmPlan(world([e({ to_account_id: 'sav' }), b()]))).toHaveLength(0)   // only payments onto a card or loan
    expect(confirmPlan(world([e(), b({ account_id: 'sav' })]))).toHaveLength(0)
  })
  it('leaves a card the bank feeds to the duplicate engine: no automatic link, and a link by hand keeps the bank row an expense', () => {
    const e = tx({ id: 'e', date: '2026-12-01', kind: 'transfer', to_account_id: 'card', payee: 'Summit Card', amount: 300 }), b = bank({ id: 'b', date: '2026-11-30', payee: 'SUMMIT CARD PAYMENT', amount: 300 })
    const fedCard = world([e, b, bank({ date: '2026-11-15', account_id: 'card', payee: 'GROCER', amount: 40 })])
    expect(confirmPlan(fedCard)).toHaveLength(0); expect(confirmPatch(fedCard, e, b).kind).toBeUndefined()   // the card's own row, when it arrives, can only pair with an expense
    expect(confirmPatch(world([e, b]), e, b)).toMatchObject({ kind: 'transfer', to_account_id: 'card' })
  })
  it('offers a close amount for a plain purchase only — a payment onto another account is linked to the cent or not at all', () => {
    const span = [bank({ date: '2026-08-04', payee: 'GROCER', amount: 31 }), bank({ date: '2026-12-04', payee: 'GROCER', amount: 33 })]
    const d = world([...span, bank({ id: 'b', date: '2026-11-12', payee: 'AUTO LENDER', amount: 110 }), tx({ id: 'loan', date: '2026-11-10', kind: 'transfer', to_account_id: 'card', payee: 'Auto Lender', amount: 100 }), tx({ id: 'buy', date: '2026-11-10', payee: 'Auto Lender', amount: 100 })])
    const u = new Map(unconfirmedEntries(d, T0).map(x => [x.txn.id, x])); expect(u.get('loan')!.candidates).toHaveLength(0); expect(u.get('buy')!.candidates.map(c => [c.txn.id, c.exact])).toEqual([['b', false]])
  })
  it('a plain typed purchase linked by hand keeps the bank row an expense', () => {
    const d = world([]); expect(confirmPatch(d, tx({ payee: 'Cable Co', amount: 82.4, category_id: cat('Internet').id }), bank({ payee: 'CABLE CO', amount: 82.4 }))).toEqual({ category_id: cat('Internet').id })
  })
})

describe('insights', () => {
  it('says nothing for an empty household, and never throws on the demo', () => {
    expect(buildInsights(world([]), S, T0)).toEqual([])
    const { data, household } = demoSeed(); const list = buildInsights(data, { ...SETTINGS_DEFAULTS, ...household.settings }, T0)
    expect(list.length).toBeGreaterThan(0); for (const i of list) { expect(i.title).toBeTruthy(); expect(i.why).toBeTruthy(); if (i.severity !== 'good') expect(i.action).toBeTruthy(); if (i.drill) expect(drillLines(data, i.drill).length).toBeGreaterThan(0) }
    expect(new Set(list.map(i => i.id)).size).toBe(list.length)
  })
  it('the drill-down of an insight holds exactly the transactions it counted', () => {
    const fees = [bank({ id: 'f1', date: '2026-09-15', payee: 'MONTHLY MAINTENANCE FEE', amount: 12 }), bank({ id: 'f2', date: '2026-10-15', payee: 'MONTHLY MAINTENANCE FEE', amount: 12 }), bank({ id: 'f3', date: '2026-10-16', payee: 'OVERDRAFT ITEM FEE', amount: 15 })]
    const d = world([...months(), ...fees, bank({ date: '2026-10-20', payee: 'HARDWARE STORE', amount: 900, category_id: cat('Home maintenance')?.id ?? null })])
    const i = one(d, 'fees'); expect(i.title).toContain('$39.00'); expect(i.count).toBe(3); expect(i.action).toContain('MONTHLY MAINTENANCE FEE'); expect(i.severity).toBe('warn')
    const ls = drillLines(d, i.drill!); expect(ls.map(l => l.txn.id).sort()).toEqual(['f1', 'f2', 'f3']); expect(summarize(d, ls).total).toBe(39)
    expect(kinds(world(months()))).toContain('good')   // no fees at all is said too
  })
  it('finds returned payments and the times savings covered checking', () => {
    const d = world([...months(), bank({ id: 'r', date: '2026-10-12', kind: 'income', payee: 'RETURN OF POSTED CHECK / ITEM', amount: 210 }), bank({ date: '2026-08-20', payee: 'STOP PAYMENT FEE', amount: 35 }),
      ...['2026-10-02', '2026-10-19', '2026-11-08'].map((date, k) => bank({ id: 'od' + k, date, kind: 'transfer', account_id: 'sav', to_account_id: 'chk', payee: 'OVERDRAFT PROTECTION TRANSFER', amount: 100 + k * 30 }))])
    const r = one(d, 'returned'); expect(r.count).toBe(1); expect(drillLines(d, r.drill!).map(l => l.txn.id)).toEqual(['r'])
    const s = one(d, 'ran_short'); expect(s.title).toContain('3 times'); expect(s.why).toContain('$390.00'); expect(s.action).toContain('$200'); expect(one(d, 'fees').count).toBe(1)
  })
  it('points at a habit by merchant and by category, with what one fewer a week keeps', () => {
    const coffee = [...Array(12)].map((_, k) => bank({ date: addDays('2026-09-10', k * 7), payee: 'COFFEE HOUSE #' + (100 + k), amount: 9, category_id: cat('Coffee & snacks').id }))
    const dining = [...Array(14)].map((_, k) => bank({ date: addDays('2026-09-12', k * 6), payee: ['CHIPOTLE', 'OLIVE GARDEN', 'CONDADO'][k % 3], amount: 45, category_id: cat('Dining out').id }))
    const d = world([...months(), ...coffee, ...dining])
    const hb = one(d, 'habit'); expect(hb.count).toBe(12); expect(hb.impact).toBe(468); expect(drillLines(d, hb.drill!)).toHaveLength(12)
    const ch = buildInsights(d, S, T0).filter(i => i.kind === 'category_habit'); expect(ch.map(i => i.id)).toEqual(['category_habit:Dining out'])   // coffee is one merchant: its own insight says it
    expect(summarize(d, drillLines(d, ch[0].drill!)).total).toBe(14 * 45)
  })
  it('compares last month with the months before, by category', () => {
    const d = world([...months(), ...['2026-08', '2026-09', '2026-10'].map(m => bank({ date: m + '-09', payee: 'TARGET', amount: 100, category_id: cat('Shopping').id })), bank({ date: '2026-11-09', payee: 'BEST BUY', amount: 620, category_id: cat('Shopping').id })])
    const u = one(d, 'category_up'); expect(u.title).toBe('Shopping was $520 above usual in November 2026'); expect(u.severity).toBe('warn'); expect(summarize(d, drillLines(d, u.drill!)).total).toBe(620)
  })
  it('offers to count a marked pair between your own accounts as one transfer', () => {
    const d = world([...months(), bank({ id: 'o', date: '2026-11-30', payee: 'ONLINE TRANSFER TO SAV 1111', amount: 750, dedupe_ok: true }), bank({ id: 'i', date: '2026-11-30', kind: 'income', account_id: 'sav', payee: 'ONLINE TRANSFER FROM CHK 2222', amount: 750, dedupe_ok: true })])
    const t = one(d, 'own_transfer'); expect(t.fix).toEqual({ kind: 'one_transfer', out: 'o', into: 'i', to: 'sav' }); expect(t.count).toBe(2); expect(drillLines(d, t.drill!)).toHaveLength(2)
    expect(kinds(world([...months(), bank({ date: '2026-11-30', payee: 'ZELLE TO JORDAN', amount: 750, dedupe_ok: true }), bank({ date: '2026-11-30', kind: 'income', account_id: 'sav', payee: 'PAYROLL', amount: 750, dedupe_ok: true })]))).not.toContain('own_transfer')
  })
  it('reports charged twice, entries with no bank record, purchases with no category, and pay-later plans', () => {
    const d = world([...months(), bank({ id: 'h1', date: '2026-11-10', payee: 'HULU', amount: 17.99, category_id: cat('Groceries').id }), bank({ id: 'h2', date: '2026-11-10', payee: 'HULU', amount: 17.99, category_id: cat('Groceries').id }),
      tx({ id: 'typed', date: '2026-10-14', payee: 'Cable Co', amount: 82.4, category_id: cat('Internet').id }), ...[1, 2, 3].map(k => bank({ date: `2026-11-1${k}`, payee: 'MYSTERY ' + k, amount: 50 })),
      bank({ date: '2026-10-05', payee: 'AFFIRM PAY', amount: 40, category_id: cat('Shopping').id }), bank({ date: '2026-11-05', payee: 'KLARNA', amount: 25, category_id: cat('Shopping').id })])
    const dc = one(d, 'double_charge'); expect(dc.fix).toEqual({ kind: 'not_duplicate', ids: ['h1', 'h2'] })
    const un = one(d, 'unconfirmed'); expect(un.count).toBe(1); expect(un.link?.to).toBe('/transactions?dups=1'); expect(drillLines(d, un.drill!).map(l => l.txn.id)).toEqual(['typed'])
    const uc = one(d, 'uncategorized'); expect(uc.count).toBe(3); expect(uc.title).toContain('$150')
    const pl = one(d, 'pay_later'); expect(pl.title).toContain('2 lenders'); expect(pl.severity).toBe('warn')
  })
  it('counts purchases by transaction, keeps a drill-down to what it counted, and reads nothing left out of the figures', () => {
    const dining = [...Array(13)].map((_, k) => bank({ id: 'din' + k, date: addDays('2026-09-12', k * 6), payee: 'BISTRO ' + (k % 4), amount: 30, category_id: cat('Dining out').id }))
    const d = world([...months(), ...dining, bank({ id: 'ref', date: '2026-11-11', kind: 'income', account_id: 'card', payee: 'STORE REFUND', amount: 25 }), ...[1, 2, 3].map(k => bank({ date: `2026-11-1${k}`, payee: 'MYSTERY ' + k, amount: 50 })),
      bank({ date: '2026-10-12', kind: 'income', payee: 'RETURN OF POSTED ITEM', amount: 210, exclude_from_budget: true }), bank({ date: '2026-10-05', payee: 'AFFIRM PAY', amount: 40, exclude_from_budget: true }), bank({ date: '2026-11-05', payee: 'KLARNA', amount: 25, exclude_from_budget: true })])
    const ch = one(d, 'category_habit'); expect(ch.title).toContain('13 purchases'); expect(ch.drill).toMatchObject({ category: 'Dining out', priority: 'Discretionary' })
    const uc = one(d, 'uncategorized'); expect(uc.title).toContain('3 purchases ($150)'); const ls = drillLines(d, uc.drill!); expect(ls).toHaveLength(3); expect(summarize(d, ls).total).toBe(150)   // the refund with no category is not in the list
    expect(kinds(d)).not.toContain('returned'); expect(kinds(d)).not.toContain('pay_later')
    // one receipt split into twelve slices is one purchase, not a habit
    const big = bank({ id: 'big', date: '2026-11-20', payee: 'WAREHOUSE CLUB', amount: 360, category_id: null })
    const split = world([...months(), big], { splits: [...Array(12)].map((_, k) => ({ id: 'sp' + k, household_id: 'h', transaction_id: 'big', category_id: cat('Dining out').id, amount: 30, memo: null, sort_order: k })) as Data['splits'] })
    expect(kinds(split)).not.toContain('category_habit')
  })
  it('notices the same thing listed as two accounts, and a bank that stopped sending', () => {
    const car = (id: string, balance: number) => acct(id, 'Truck', 'other_asset', { balance })
    const d = world([...months(), bank({ date: '2026-11-28', account_id: 'h', payee: 'GROCER', amount: 20 }), tx({ date: '2026-11-01', account_id: 'r', payee: 'typed', amount: 5 })], { accounts: [acct('chk', 'Everyday Checking', 'checking', { bank_balance: 120, bank_balance_as_of: '2026-12-04' }), acct('h', 'Second Bank Checking', 'checking', { bank_balance: 950, bank_balance_as_of: '2026-11-29' }), acct('r', 'Reconciled by hand', 'credit_card', { bank_balance: 300, bank_balance_as_of: '2026-10-31' }), car('c1', 19500), car('c2', 19000)] })
    const two = one(d, 'same_account_twice'); expect(two.why).toContain('$19,000 is counted twice'); expect(two.drill).toBeNull(); expect(two.link?.to).toBe('/accounts')
    const fs = one(d, 'feed_stopped'); expect(fs.why).toContain('Second Bank Checking'); expect(fs.why).not.toContain('Reconciled by hand'); expect(fs.title).toContain('1 account'); expect(fs.link?.to).toBe('/connections')
    expect(kinds(world([...months(), bank({ date: '2026-11-28', account_id: 'h', payee: 'GROCER', amount: 20 })], { accounts: [acct('chk', 'A', 'checking', { bank_balance: 120, bank_balance_as_of: '2026-11-29' }), acct('h', 'B', 'checking', { bank_balance: 950, bank_balance_as_of: '2026-11-29' })] }))).not.toContain('feed_stopped')   // every feed equally old is one late sync, not one bank
  })
  it('puts the most pressing first, and a hidden insight stays away for 30 days', () => {
    const d = world([...months(), bank({ date: '2026-11-20', payee: 'CARD SERVICES', memo: 'Late fee', amount: 29 }), ...[1, 2, 3].map(k => bank({ date: `2026-11-1${k}`, payee: 'MYSTERY ' + k, amount: 50 }))])
    const all = buildInsights(d, S, T0); const rank = { crit: 0, warn: 1, info: 2, good: 3 }
    expect(all[0].severity).toBe('crit'); expect(all.map(i => rank[i.severity])).toEqual(all.map(i => rank[i.severity]).slice().sort((a, b) => a - b))
    const hide = hideInsight({ gone: '2026-01-01' }, all[0].id, T0); expect(hide).toEqual({ [all[0].id]: '2027-01-04' })
    expect(visibleInsights(all, hide, T0).map(i => i.id)).not.toContain(all[0].id); expect(visibleInsights(all, hide, '2027-01-04')).toHaveLength(all.length)
    expect(INSIGHT_DAYS).toBe(90)
  })
})
