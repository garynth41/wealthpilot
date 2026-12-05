// Duplicate review: pairs that look alike but are not clear-cut (decide each), entries recorded by hand that the bank never confirmed
// (0.40.0 — link each to its bank row, correct it, or keep it), and every merged duplicate (undo any).
import { useMemo } from 'react'
import { useData } from '../app/hooks'
import { useStore } from '../app/store'
import type { Account, Data, OffBooks, Transaction } from '../app/data/types'
import { Btn, Note, Pill, MHead, MBody, MFoot, useConfirm } from '../components/ui'
import { planDedupe, keeperOrder, keeperPatch, origin, dedupeOptions, type DTxn, type DedupeOptions } from '../lib/dedupe'
import { fmtD } from '../lib/dates'
import { fm2 } from '../lib/money'
import { unconfirmedEntries, confirmPlan, confirmPatch, WAIT_DAYS } from '../lib/unconfirmed'
import { Link } from 'react-router-dom'
import { linkTo } from '../lib/focus'

const ORIGIN: Record<string, [string, string]> = { bank: ['bank feed', 'good'], file: ['statement file', 'info'], typed: ['typed / email', 'idle'] }
const srcPill = (t: Transaction) => { const o = origin(t as unknown as DTxn); const [l, c] = ORIGIN[o]; return <Pill cls={c}>{t.source === 'email' ? 'email' : l}</Pill> }

export function duplicateCounts(txns: Transaction[], merged: Transaction[], accounts: Account[] = [], options?: DedupeOptions | null, off?: OffBooks | null) {
  const plan = planDedupe(txns as unknown as DTxn[], accounts, options, off ? { rows: off.transactions as unknown as DTxn[], accounts: off.accounts } : null)
  return { review: plan.review.length, pendingAuto: plan.auto.reduce((n, g) => n + g.dups.length, 0), merged: merged.length }
}

/** What the review still holds beyond look-alike pairs (0.40.0): entries with no bank record to settle, and payments about to be linked on their own. */
export const unconfirmedCounts = (d: Data, options?: DedupeOptions | null) => ({ review: unconfirmedEntries(d).length, auto: dedupeOptions(options).auto === 'off' ? 0 : confirmPlan(d).length })

export function DuplicatesReview({ onDone }: { onDone: () => void }) {
  const { data, acctLabels, guarded, canEdit, settings } = useData(); const st = useStore.getState; const confirm = useConfirm()
  const plan = useMemo(() => planDedupe(data.transactions as unknown as DTxn[], data.accounts, settings.dedupe, data.off ? { rows: data.off.transactions as unknown as DTxn[], accounts: data.off.accounts } : null), [data.transactions, data.accounts, settings.dedupe, data.off])
  const byId = useMemo(() => new Map([...data.transactions, ...data.duplicates].map(t => [t.id, t])), [data.transactions, data.duplicates])
  const line = (t?: Transaction) => t ? <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr 150px 92px 110px', gap: 8, alignItems: 'center', fontSize: 13 }}>
    <span>{fmtD(t.date)}</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.payee || ''}><Link to={linkTo('/transactions', t.id)} onClick={onDone}>{t.payee || <i style={{ color: 'var(--ink-3)' }}>no payee</i>}</Link></span>
    <span style={{ color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.account_id ? acctLabels[t.account_id] : t.to_account_id ? '→ ' + acctLabels[t.to_account_id] : 'no account'}</span>
    <b className="num" style={{ textAlign: 'right' }}>{t.kind === 'income' ? '+' : '−'}{fm2(t.amount)}</b><span>{srcPill(t)}</span></div> : null
  const merge = (a: string, b: string) => guarded(async () => {
    const [k, d] = [byId.get(a)!, byId.get(b)!].sort((x, y) => keeperOrder(x as unknown as DTxn, y as unknown as DTxn))
    await st().mergeDuplicates(k.id, [d.id], keeperPatch(k as unknown as DTxn, [d as unknown as DTxn]) as Partial<Transaction>)
  }, 'Merged — one copy kept')
  const keepBoth = (a: string, b: string) => guarded(() => st().notDuplicates([a, b]), 'Marked as two different transactions')
  // 0.40.0: entries recorded by hand with no bank record behind them, and the payments the next pass will link on its own
  const loose = useMemo(() => unconfirmedEntries(data), [data])
  // with automatic merging switched off nothing is linked in a pass: those payments are decided one by one in the list below
  const toLink = useMemo(() => (dedupeOptions(settings.dedupe).auto === 'off' ? 0 : confirmPlan(data).length), [data, settings.dedupe])
  const samePayment = (entryId: string, bankId: string) => guarded(async () => {
    const e = byId.get(entryId), b = byId.get(bankId); if (!e || !b) return
    await st().mergeDuplicates(b.id, [e.id], confirmPatch(st().data, e, b))
  }, 'Linked — the bank row is kept, your entry is hidden')
  const keepAsRecorded = (id: string) => guarded(() => st().notDuplicates([id]), 'Kept as recorded — it will not be asked about again')
  const merged = data.duplicates.slice().sort((a, b) => b.date.localeCompare(a.date))
  return <><MHead title="Duplicate transactions" /><MBody>
    <Note>Every new transaction — from the bank feed, a statement file, email or typed by hand — is checked against what is already there. Clear-cut copies are merged automatically (the bank's copy is kept and inherits the category); a card or loan payment that arrives as two bank rows — out of checking or savings, onto the card — becomes one transfer, and an emailed or typed copy of it merges in too. Nothing is deleted, and any merge can be undone below (undoing the card side of a payment puts both rows back as they arrived). Look-alikes that could be real (two identical charges on one day, the same amount in two accounts) wait here for you.</Note>
    {plan.auto.length === 0 && toLink > 0 && <div className="msg warn">{toLink} payment{toLink === 1 ? '' : 's'} you recorded by hand match{toLink === 1 ? 'es' : ''} a bank row to the cent and {toLink === 1 ? 'is' : 'are'} not linked yet{canEdit ? '' : ' — someone with edit access can link them'}. {canEdit && <Btn sm primary onClick={() => guarded(() => st().autoDedupe())}>Link them now</Btn>}</div>}
    {plan.auto.length > 0 && <div className="msg warn">{plan.auto.reduce((n, g) => n + g.dups.length, 0)} clear-cut duplicate{plan.auto.length === 1 ? '' : 's'} not merged yet{canEdit ? '' : ' — someone with edit access can merge them'}. {canEdit && <Btn sm primary onClick={() => guarded(() => st().autoDedupe())}>Merge them now</Btn>}</div>}
    <h3 style={{ margin: '14px 0 6px', display: 'flex', alignItems: 'center', gap: 10 }}>Needs your decision ({plan.review.length}){canEdit && plan.review.length > 1 && <Btn sm onClick={async () => { if (await confirm(`Keep all ${plan.review.length} pairs as separate transactions? They will not be offered again.`)) await guarded(() => st().notDuplicates([...new Set(plan.review.flatMap(p => [p.a, p.b]))]), 'All kept as separate transactions') }}>Keep all as separate</Btn>}</h3>
    {plan.review.length === 0 ? <div className="empty">Nothing to decide.</div> : plan.review.map(p => <div key={p.a + p.b} className="card" style={{ padding: 10, marginBottom: 8, boxShadow: 'none', border: '1px solid var(--line)' }}>
      {line(byId.get(p.a))}{line(byId.get(p.b))}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}><span className="note" style={{ margin: 0, flex: 1 }}>{p.reason}</span>
        {canEdit && <><Btn sm primary onClick={() => merge(p.a, p.b)}>Same transaction — keep one</Btn><Btn sm onClick={() => keepBoth(p.a, p.b)}>Two different transactions</Btn></>}</div></div>)}
    <h3 style={{ margin: '14px 0 6px' }} data-testid="loose-h">Recorded by hand, not confirmed by the bank ({loose.length})</h3>
    {loose.length === 0 ? <div className="empty">No recorded payments need review.</div> : <>
      <Note>These are payments you typed, took from email or marked paid on an account the bank reports on — and the bank has not shown them. Either the bank shows the payment as a separate row (then it is counted twice until the two are linked), or the bank never saw it. An entry waits {WAIT_DAYS} days for the bank before it is listed.</Note>
      {loose.map(u => <div key={u.txn.id} className="card" data-loose={u.txn.id} style={{ padding: 10, marginBottom: 8, boxShadow: 'none', border: '1px solid var(--line)' }}>
        {line(u.txn)}
        {u.candidates.length === 0 ? <div className="note" style={{ margin: '6px 0 0' }}>{u.feedTo ? `The bank's rows for this account run to ${fmtD(u.feedTo)} and show no payment like it.` : 'It names no account, and no bank-linked account shows a payment like it.'} If it was paid from somewhere else, open it and correct the account; if it was never paid, delete it.</div>
          : u.candidates.map(c => <div key={c.txn.id} style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed var(--line)' }}>{line(c.txn)}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}><span className="note" style={{ margin: 0, flex: 1 }}>The bank shows {c.why}.</span>{canEdit && <Btn sm primary onClick={() => samePayment(u.txn.id, c.txn.id)}>Same payment — keep the bank's</Btn>}</div></div>)}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}><Link className="btn sm" to={linkTo('/transactions', u.txn.id)} onClick={onDone}>Open to correct or delete</Link>{canEdit && <Btn sm onClick={() => keepAsRecorded(u.txn.id)}>Keep as recorded</Btn>}</div>
      </div>)}</>}
    <h3 style={{ margin: '14px 0 6px' }}>Merged — hidden from every total ({merged.length})</h3>
    {merged.length === 0 ? <div className="empty">No merged duplicates.</div> : <div className="tblwrap" style={{ maxHeight: 320 }}><table className="tbl"><thead><tr><th>Date</th><th>Duplicate</th><th className="num">Amount</th><th>From</th><th>Kept copy</th><th /></tr></thead><tbody>
      {merged.map(d => { const k = byId.get(d.duplicate_of || ''); return <tr key={d.id}><td>{fmtD(d.date)}</td><td>{d.payee}</td><td className="num">{fm2(d.amount)}</td><td>{srcPill(d)}</td><td>{k ? `${fmtD(k.date)} · ${k.payee || ''}` : '—'}</td><td>{canEdit && <Btn sm onClick={() => guarded(() => st().restoreDuplicate(d.id), 'Restored — it will not be merged again')}>Undo</Btn>}</td></tr> })}
    </tbody></table></div>}
  </MBody><MFoot><Btn onClick={onDone}>Close</Btn></MFoot></>
}
