// Row types — one per table in supabase/migrations/0001_init.sql. Keep in sync with the schema.
export type UUID = string
export type ISODate = string           // 'YYYY-MM-DD'
export type Role = 'owner' | 'editor' | 'viewer'

interface Stamped { id: UUID; household_id: UUID; created_at?: string; updated_at?: string; created_by?: UUID | null; updated_by?: UUID | null }

export type AccountKind = 'checking' | 'savings' | 'cash' | 'investment' | 'retirement' | 'credit_card' | 'store_card' | 'loan' | 'auto_loan' | 'student_loan' | 'mortgage' | 'bnpl' | 'line_of_credit' | 'medical' | 'collection' | 'other_asset' | 'other_liability'
export const ASSET_KINDS: AccountKind[] = ['checking', 'savings', 'cash', 'investment', 'retirement', 'other_asset']
export const LIABILITY_KINDS: AccountKind[] = ['credit_card', 'store_card', 'loan', 'auto_loan', 'student_loan', 'mortgage', 'bnpl', 'line_of_credit', 'medical', 'collection', 'other_liability']
export const REVOLVING_KINDS: AccountKind[] = ['credit_card', 'store_card', 'bnpl', 'line_of_credit']
export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = { checking: 'Checking', savings: 'Savings', cash: 'Cash', investment: 'Investment', retirement: 'Retirement', other_asset: 'Other asset', credit_card: 'Credit card', store_card: 'Store card', loan: 'Personal loan', auto_loan: 'Auto loan', student_loan: 'Student loan', mortgage: 'Mortgage', bnpl: 'Buy now pay later', line_of_credit: 'Line of credit', medical: 'Medical debt', collection: 'Collection', other_liability: 'Other debt' }
export interface Account extends Stamped {
  ref?: string | null; name: string; kind: AccountKind; institution?: string | null; last4?: string | null
  balance: number; balance_as_of?: ISODate | null
  /** what the institution last reported (bank feed, statement or reconciliation); null = no bank figure, the book balance is all there is */
  bank_balance?: number | null; bank_balance_as_of?: ISODate | null; last_reconciled_on?: ISODate | null; last_reconciled_balance?: number | null
  credit_limit?: number | null; apr: number
  /** promotional rate (0.20.0): promo_apr applies through promo_until, then apr takes over */
  promo_apr?: number | null; promo_until?: ISODate | null
  /** 0.22.0: who inherits the account (retirement / brokerage beneficiary, POD/TOD on bank accounts) and when it was last checked */
  beneficiary?: string | null; beneficiary_reviewed_on?: ISODate | null
  /** 0.24.0: property and vehicles — what the asset is, the loan against it (for equity), and a yearly value change guide (+ loses value) */
  asset_type?: AssetType | null; linked_account_id?: UUID | null; depreciation_pct?: number | null; value_source?: string | null
  statement_date?: ISODate | null; statement_balance?: number | null; minimum_payment: number; due_date?: ISODate | null; planned_payment?: number | null
  autopay: boolean; autopay_account_id?: UUID | null; last_paid_due?: ISODate | null
  include_in_cash: boolean; include_in_net_worth: boolean
  /** 0.28.0: left out of the household's figures — the account, its balance and everything on it are kept (and still synced) but shown and
   *  counted nowhere until it is switched back on. See lib/leftOut.ts. */
  excluded?: boolean
  status: 'Active' | 'Paid off' | 'Closed' | 'Hidden'; color?: string | null; icon?: string | null; sort_order: number; notes?: string | null
}
export interface Statement extends Stamped { ref?: string | null; account_id: UUID; statement_date: ISODate; statement_balance: number; minimum_payment: number; due_date?: ISODate | null; paid_on?: ISODate | null; paid_amount?: number | null; source: string; notes?: string | null }

export type Priority = 'Essential' | 'Important' | 'Discretionary'
export type CostType = 'Fixed' | 'Variable' | 'Irregular'
export interface Category extends Stamped {
  ref?: string | null; name: string; group?: string | null; kind: 'expense' | 'income' | 'transfer'; priority: Priority; cost_type: CostType
  default_budget: number; budget_cadence: 'period' | 'monthly' | 'yearly'; rollover: boolean
  color?: string | null; icon?: string | null; sort_order: number; archived: boolean; notes?: string | null
}

export type PayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'quarterly' | 'yearly' | 'irregular'
export const PAY_FREQ_LABEL: Record<PayFrequency, string> = { weekly: 'Weekly', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly', irregular: 'Irregular' }
export interface PaySchedule extends Stamped {
  ref?: string | null; name: string; payer?: string | null; kind: 'salary' | 'hourly' | 'benefit' | 'severance' | 'side' | 'rental' | 'investment' | 'support' | 'other'
  frequency: PayFrequency; anchor_date: ISODate; semimonthly_days?: number[] | null
  gross_amount?: number | null; net_amount: number; hours_per_period?: number | null; hourly_rate?: number | null
  deposit_account_id?: UUID | null; category_id?: UUID | null; starts_on?: ISODate | null; ends_on?: ISODate | null
  status: 'Active' | 'Paused' | 'Ended'; notes?: string | null
}

export type PeriodType = 'month' | 'week' | 'biweekly' | 'semimonthly' | 'pay' | 'custom'
export interface BudgetPeriod extends Stamped { ref?: string | null; period_type: PeriodType; start_date: ISODate; end_date: ISODate; label?: string | null; status: 'planned' | 'open' | 'closed'; expected_income: number; notes?: string | null }
export interface BudgetLine extends Stamped { period_id: UUID; category_id: UUID; planned: number; rollover_in: number; notes?: string | null }

/** One slice of a split transaction (0.19.0): the slice's category and amount; all slices sum to the parent's amount. */
export interface TransactionSplit extends Stamped { ref?: string | null; transaction_id: UUID; category_id?: UUID | null; amount: number; memo?: string | null; sort_order: number }
/** A receipt or document on a transaction (0.19.0); the file is in the private `attachments` bucket at `path`. */
export interface Attachment extends Stamped { ref?: string | null; transaction_id?: UUID | null; statement_id?: UUID | null; name: string; path: string; mime?: string | null; size: number; source?: 'upload' | 'email' }
/** A household comment on a transaction (0.21.0). Anyone in the household can post; you edit or delete your own. */
export interface TransactionComment { id: UUID; household_id: UUID; transaction_id: UUID; body: string; author_email?: string | null; created_by?: UUID | null; created_at?: string; updated_at?: string }
/** A saved what-if (0.20.0): the slider state of one planner, named so it can be reloaded and compared. Shapes in lib/scenarios.ts. */
export type ScenarioKind = 'forecast' | 'debt' | 'goal' | 'retirement' | 'plan'
export interface Scenario extends Stamped { ref?: string | null; name: string; kind: ScenarioKind; assumptions: Record<string, unknown>; notes?: string | null; pinned: boolean; sort_order: number }
export type TxnKind = 'expense' | 'income' | 'transfer'
export type TxnSource = 'manual' | 'email' | 'import' | 'recurring' | 'statement' | 'adjustment'
export interface Transaction extends Stamped {
  ref?: string | null; date: ISODate; kind: TxnKind; amount: number
  account_id?: UUID | null; to_account_id?: UUID | null; category_id?: UUID | null
  payee?: string | null; memo?: string | null; tags: string[]
  status: 'pending' | 'cleared' | 'void'; source: TxnSource
  recurring_id?: UUID | null; pay_schedule_id?: UUID | null; goal_id?: UUID | null; email_item_id?: UUID | null; external_id?: string | null
  exclude_from_budget: boolean
  /** set when this row is a duplicate of another transaction (the keeper): it stays in the database but out of every total */
  duplicate_of?: UUID | null
  /** the owner said this row is not a duplicate — never merge it automatically */
  dedupe_ok?: boolean
  /** 0.39.2, on a hidden duplicate: its posting was taken back off the stored balance when it was merged, so restoring it puts the posting
   *  back (migration 0026). False on a copy merged before then — restoring one of those changes no balance. */
  unposted?: boolean
  /** check register: the check number; cleared_on = the bank date it cleared; reconciliation_id = the completed reconciliation it was ticked in */
  check_number?: string | null; cleared_on?: ISODate | null; reconciliation_id?: UUID | null
}

/** One completed statement reconciliation for an account (immutable once completed). */
export interface Reconciliation extends Stamped {
  ref?: string | null; account_id: UUID; statement_date: ISODate; statement_balance: number; opening_balance: number
  cleared_deposits: number; cleared_payments: number; item_count: number; book_balance: number; outstanding_checks: number; deposits_in_transit: number; reconciled_balance: number; variance: number
  adjustment: number; adjustment_reason?: string | null; status: 'completed' | 'completed_with_adjustment'; notes?: string | null; completed_at: string; completed_by?: UUID | null; completed_by_email?: string | null
}
export interface ReconciliationInput { account_id: UUID; statement_date: ISODate; statement_balance: number; opening_balance: number; cleared_ids: UUID[]; book_balance: number; cleared_deposits: number; cleared_payments: number; outstanding_checks: number; deposits_in_transit: number; reconciled_balance: number; variance: number; adjustment: number; adjustment_reason: string | null; notes: string | null }
export type AuditKind = 'import' | 'sync' | 'sync_failure' | 'adjustment' | 'override' | 'reconciliation' | 'correction' | 'balance_change' | 'match' | 'unmatch' | 'register'
/** Immutable audit trail (cash operations): never updated or deleted. */
export interface AuditEvent { id: UUID; household_id: UUID; account_id?: UUID | null; kind: AuditKind; summary: string; detail?: Record<string, unknown> | null; user_id?: UUID | null; user_email?: string | null; created_at: string }

export type RecurringKind = 'bill' | 'subscription' | 'debt_payment' | 'income' | 'transfer' | 'savings'
export type RecurringFreq = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'every_2_months' | 'quarterly' | 'every_6_months' | 'yearly' | 'irregular'
export const REC_FREQ_LABEL: Record<RecurringFreq, string> = { weekly: 'Weekly', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month', monthly: 'Monthly', every_2_months: 'Every 2 months', quarterly: 'Quarterly', every_6_months: 'Every 6 months', yearly: 'Yearly', irregular: 'Irregular' }
export interface Recurring extends Stamped {
  ref?: string | null; name: string; payee?: string | null; kind: RecurringKind; amount: number; amount_varies: boolean
  frequency: RecurringFreq; day_of_month?: number | null; next_due?: ISODate | null
  account_id?: UUID | null; liability_account_id?: UUID | null; category_id?: UUID | null
  autopay: boolean; reminder_days: number; starts_on?: ISODate | null; ends_on?: ISODate | null
  status: 'Active' | 'Paused' | 'Cancelled'; last_paid_on?: ISODate | null; last_paid_amount?: number | null; notes?: string | null; sort_order: number
}
export interface BillOccurrence extends Stamped { recurring_id: UUID; due_date: ISODate; amount: number; status: 'due' | 'scheduled' | 'paid' | 'skipped' | 'overdue'; paid_on?: ISODate | null; transaction_id?: UUID | null; email_item_id?: UUID | null; notes?: string | null; /** 0.39.2: set while a payment for this due date is being recorded (migration 0026); a claim older than two minutes has lapsed */ claimed_at?: string | null }

export interface Goal extends Stamped {
  ref?: string | null; name: string; kind: 'savings' | 'emergency_fund' | 'debt_payoff' | 'sinking_fund' | 'purchase' | 'other'
  target_amount: number; target_date?: ISODate | null; account_id?: UUID | null; starting_amount: number; monthly_contribution: number; priority: number
  status: 'Active' | 'Paused' | 'Reached' | 'Cancelled'; color?: string | null; icon?: string | null; notes?: string | null; sort_order: number
  /** 0.22.0: the target is in dollars of target_base_date (default: when the goal was created) and grows at inflation_pct a year to the target date */
  inflation_pct?: number | null; target_base_date?: ISODate | null
}
export interface GoalContribution extends Stamped { goal_id: UUID; date: ISODate; amount: number; transaction_id?: UUID | null; notes?: string | null }

export type AssetClass = 'stock' | 'etf' | 'mutual_fund' | 'bond' | 'real_estate' | 'cash' | 'crypto' | 'alternative' | 'other'
export const ASSET_CLASS_LABEL: Record<AssetClass, string> = { stock: 'Stocks', etf: 'ETFs', mutual_fund: 'Mutual funds', bond: 'Bonds', real_estate: 'Real estate', cash: 'Cash', crypto: 'Crypto', alternative: 'Alternatives', other: 'Other' }
export interface Holding extends Stamped {
  ref?: string | null; account_id?: UUID | null; symbol?: string | null; name: string; asset_class: AssetClass; sector?: string | null; risk: 'low' | 'medium' | 'high'
  quantity: number; cost_basis: number; price: number; price_as_of?: ISODate | null; value?: number; expense_ratio?: number | null; yield_pct?: number | null; notes?: string | null; sort_order: number
  /** 'auto' = the daily price feed updates price/price_as_of from the symbol; 'manual' = typed by hand (private assets, cash) */
  price_source?: 'auto' | 'manual'
}
/** A purchase lot of a holding (0.22.0): date, quantity and total cost — for short/long-term gains and tax-loss harvesting (lib/lots.ts). */
export interface HoldingLot extends Stamped { holding_id: UUID; acquired_on: ISODate; quantity: number; cost: number; notes?: string | null }
export type InsuranceKind = 'life' | 'term_life' | 'health' | 'dental' | 'vision' | 'disability' | 'long_term_care' | 'auto' | 'home' | 'renters' | 'umbrella' | 'pet' | 'travel' | 'other'
export const INSURANCE_KIND_LABEL: Record<InsuranceKind, string> = { life: 'Life (permanent)', term_life: 'Term life', health: 'Health', dental: 'Dental', vision: 'Vision', disability: 'Disability', long_term_care: 'Long-term care', auto: 'Auto', home: 'Homeowners', renters: 'Renters', umbrella: 'Umbrella liability', pet: 'Pet', travel: 'Travel', other: 'Other' }
/** An insurance policy (0.22.0). Only the last four characters of the policy number are kept. */
export interface InsurancePolicy extends Stamped { ref?: string | null; kind: InsuranceKind; name: string; carrier?: string | null; insured?: string | null; policy_last4?: string | null; coverage?: number | null; deductible?: number | null; premium: number; premium_frequency: 'monthly' | 'quarterly' | 'semiannual' | 'yearly'; renews_on?: ISODate | null; beneficiary?: string | null; through_employer: boolean; recurring_id?: UUID | null; status: 'Active' | 'Lapsed' | 'Cancelled'; notes?: string | null; sort_order: number }
/** One line of the estate checklist (0.22.0): will, powers of attorney, beneficiaries, where the documents are. */
export interface EstateItem extends Stamped { key?: string | null; label: string; area: string; status: 'todo' | 'in_progress' | 'done' | 'na'; done_on?: ISODate | null; review_on?: ISODate | null; location?: string | null; notes?: string | null; sort_order: number }
export type AssetType = 'home' | 'rental' | 'land' | 'vehicle' | 'boat' | 'collectible' | 'business' | 'other'
export const ASSET_TYPE_LABEL: Record<AssetType, string> = { home: 'Home', rental: 'Rental property', land: 'Land', vehicle: 'Vehicle', boat: 'Boat / RV', collectible: 'Collectible', business: 'Business interest', other: 'Other asset' }
/** One account's balance on one day (0.24.0) — written by the database whenever a balance changes; read-only in the app. */
export interface BalancePoint { id: UUID; household_id: UUID; account_id: UUID; as_of: ISODate; balance: number | null; bank_balance: number | null; source: 'book' | 'bank' | 'value'; created_at?: string; updated_at?: string }
/** A credit score as reported by a bureau, card issuer or monitoring app (0.24.0). */
export interface CreditScore extends Stamped { person: string; date: ISODate; score: number; bureau?: 'Equifax' | 'Experian' | 'TransUnion' | 'Combined' | 'Other' | null; model?: string | null; source?: string | null; notes?: string | null }
export interface PlannedItem extends Stamped { ref?: string | null; date: ISODate; label: string; category: string; amount: number; status: 'Planned' | 'Done' | 'Cancelled'; transaction_id?: UUID | null; notes?: string | null }
export interface NetWorthSnapshot extends Stamped { date: ISODate; cash: number; assets: number; liabilities: number; by_account: Record<string, number>; notes?: string | null }
/** What the cash calendar expected for the rest of a month, saved once that month (0.35.0) so it can be checked against what happened
 *  (lib/forecastCheck.ts). Written once and never changed: the amounts are all cash together, positive, by what kind of item they were. */
export interface ForecastSnapshot extends Stamped {
  taken_on: ISODate; through: ISODate; start_cash: number; expected_in: number; expected_out: number; expected_end: number; expected_low: number; low_date?: ISODate | null
  by_source: Partial<Record<ForecastGroup, number>>; notes?: string | null
  /** the accounts that counted as cash when it was saved: the check keeps to these, whatever is marked as cash later */
  cash_accounts?: UUID[] | null
  /** how far the transactions on file went when it was saved (the newest one's server time): anything dated the same day and entered later is not in start_cash */
  observed_at?: string | null
}
export type ForecastGroup = 'in_pay' | 'in_other' | 'out_bills' | 'out_debt' | 'out_everyday' | 'out_other'
export interface Hardship extends Stamped {
  ref?: string | null; entity: string; type: string; account_id?: UUID | null; recurring_id?: UUID | null; monthly_obligation?: number | null
  phone?: string | null; contact_name?: string | null; status: string; program?: string | null; relief_monthly?: number | null; relief_start?: ISODate | null; relief_end?: ISODate | null
  last_contact?: ISODate | null; next_followup?: ISODate | null; reference?: string | null; outcome?: string | null; notes?: string | null; sort_order: number
}

export type EmailKind = 'paid' | 'income' | 'bill' | 'scheduled' | 'pastdue' | 'declined' | 'alert' | 'balance'
export interface EmailEvidence { msg_id: string; thread_id?: string; src: string; url?: string; subject: string; date: ISODate }
export interface EmailItem extends Stamped {
  ref?: string | null; kind: EmailKind; payee?: string | null; last4?: string | null
  amount?: number | null; min_due?: number | null; balance?: number | null; fee?: number | null; due_date?: ISODate | null; txn_date?: ISODate | null; status?: string | null; autopay: boolean
  account_id?: UUID | null; category_id?: UUID | null; recurring_id?: UUID | null; transaction_id?: UUID | null; statement_id?: UUID | null; bill_item_id?: UUID | null
  src?: string | null; evidence: EmailEvidence[]; notes?: string | null
}
export interface EmailLedgerRow { household_id: UUID; message_id: string; src: string; decision: 'applied' | 'ignored'; subject?: string | null; message_at?: string | null; decided_at?: string }

export interface Household { id: UUID; name: string; currency: string; settings: Settings; created_at?: string; /** 0.25.0: a pending deletion — the household is read-only until then, and gone after */ deletion_requested_at?: string | null; deletion_requested_by?: string | null; deletion_scheduled_for?: string | null }
export interface Member { household_id: UUID; user_id: UUID; email: string; display_name?: string | null; role: Role; read_only: boolean; modules?: string[] | null; joined_at?: string; last_seen_at?: string | null; last_version?: string | null }   // modules: null = every module (see lib/access.ts)
export interface Invite { id: UUID; household_id: UUID; email: string; role: Role; read_only?: boolean; modules?: string[] | null; display_name?: string | null; created_at?: string; accepted_at?: string | null; temp_password_issued_at?: string | null; sent_at?: string | null }
/** Automatic bank sync (SimpleFIN) — the connection row and its recent runs. The access URL itself never reaches the browser. */
export interface SyncConnection { household_id: UUID; provider: string; status: 'connected' | 'error'; last_sync_at: string | null; last_error: string | null; account_map: Record<string, string>; discovered: Array<{ id: string; name: string; org: string; last4: string | null; balance: number }> }
export interface SyncLogRow { id: number; started_at: string; finished_at: string | null; trigger: 'manual' | 'daily' | 'connect' | 'backfill'; ok: boolean; accounts: number; added: number; skipped: number; message: string | null }
export interface SyncStatus { connection: SyncConnection | null; log: SyncLogRow[]; available: boolean; /** 0.25.0: when this household's manual syncs ran in the last 24 hours (for the sync limit) */ requests?: string[] }
export interface SyncResult { ok: boolean; accounts: number; added: number; skipped: number; unmapped: number; message: string; merged?: number; review?: number; earliest?: Record<string, string> }
/** What an owner asks for when inviting; the server issues the temporary password and returns it once. */
export interface InviteRequest { email: string; display_name?: string | null; role: Role; read_only: boolean; modules: string[] | null; note?: string; send?: boolean }
export interface InviteResult { user_id: UUID | null; existing: boolean; pending?: boolean; temp_password: string | null; sent: boolean; send_error?: string | null; can_send: boolean }
export interface ActivityRow { id: number; household_id: UUID; user_email?: string | null; action: string; table_name: string; record_id?: string | null; summary?: string | null; created_at: string }

/** Household-level settings stored in households.settings (merged over SETTINGS_DEFAULTS). */
export interface Settings {
  periodType: PeriodType            // how the budget is sliced: month, pay period, …
  periodAnchor?: ISODate | null     // for biweekly/custom: a known period start
  semimonthlyDays?: number[]        // e.g. [1,15]
  reserveFloor: number              // cash you will not go below
  runwayGreen: number; runwayYellow: number   // months
  dueSoonDays: number
  budgetCritPct: number             // over budget by more than this % = red
  savingsTargetPct: number          // target savings rate
  includeRetirementInCash: boolean
  payFrequencyDefault: PayFrequency
  gmail?: { clientId?: string; account?: string; since?: string; lastRun?: string | null; lastSummary?: string }
  outlook?: { clientId?: string; tenant?: string; account?: string; since?: string; lastRun?: string | null; lastSummary?: string }
  finmail?: { since?: string; auto?: boolean; /** 0.21.0: file statement and receipt PDFs from applied emails (off by default) */ savePdfs?: boolean; rules?: Record<string, { account?: string; category?: string; recurring?: string; none?: boolean }> }
  playbook?: string[]
  imports?: ImportLog[]             // statement-import history (newest first, capped at 50)
  rules?: PayeeRule[]               // payee auto-categorisation rules (see lib/rules.ts)
  retirement?: RetirementInputs     // planner inputs (see lib/retirement.ts)
  tax?: Partial<import('../../lib/tax').TaxProfile>   // tax planner profile and manual items (see lib/tax.ts)
  learnRules?: boolean              // create a rule when a category is set by hand (default true)
  autoCategorize?: boolean          // 0.31.0: file new transactions the app is sure of as they arrive (default true)
  dedupe?: { auto?: 'likely' | 'certain' | 'off'; transfers?: boolean; checks?: boolean; near?: boolean }   // 0.27.0: what the duplicate engine may do on its own (lib/dedupe.ts DedupeOptions)
  savedViews?: SavedView[]          // Transactions filter presets (0.19.0)
  /** 0.37.0: descriptions the household said are fine as they are counted — "Check your money in and out" (lib/moneyCheck.ts) stops asking about them */
  checkOk?: string[]
  notify?: NotifyPrefs              // alert channels and thresholds (0.19.0, see lib/notify.ts)
  plan?: AppliedPlan                // the Plan view's applied allocation (0.20.0) — Debts, Goals and Retirement read it
  budgetMode?: 'standard' | 'zero' | 'envelope'   // 0.22.0: zero-based (assign every dollar of income) or envelope (every line rolls over, overspending is covered from another line)
  taxInCalendar?: boolean           // 0.22.0: federal estimated-tax payments in the cash calendar (default on when a tax profile exists)
  setupDismissed?: boolean          // 0.23.0: the Dashboard's getting-started checklist was hidden
  defaultInflationPct?: number      // 0.22.0: inflation used for new goals and the insurance needs estimate (default 3)
  defaultAccounts?: Record<string, UUID>   // 0.36.0: each person's default account, by user id — the account pages open on (lib/defaultAccount.ts)
  /** 0.39.0: what comes out of each paycheck, by pay schedule id (lib/paycheck.ts) — the tax estimate, the contribution limits and the retirement
   *  planner all read it, so nothing about a paycheck is typed twice */
  payStubs?: Record<UUID, PayStub>
  /** 0.39.0: investing set-up — each account's tax type, HSA coverage, the target mix and the return assumptions (lib/contrib.ts, lib/allocation.ts) */
  invest?: InvestSettings
  /** 0.40.0: insights put away for a while on Spending Intelligence — insight id → the day it may be shown again (lib/insights.ts) */
  insightHide?: Record<string, ISODate>
}
/** One paycheck, taken apart (0.39.0). Every amount is per paycheck, in dollars. Pre-tax: `k401` (traditional 401(k), 403(b), 457, TSP), `hsa`
 *  (HSA through payroll) and `sec125` (health, dental, vision premiums, FSA and other pre-tax benefits). After-tax: `roth401k` and `afterTax`.
 *  Withheld: `fed`, `state`, `local`. The employer puts in `matchPct`% of what the employee contributes, on the first `matchUpToPct`% of gross pay,
 *  plus `hsaEmployer` a paycheck into the HSA. `ytd` is optional: the year-to-date figures from the latest pay stub and its date — when present
 *  they are used up to that date in place of "this paycheck's amounts × the paychecks so far" (a raise, a bonus or a mid-year start). */
export interface PayStub {
  k401?: number; roth401k?: number; hsa?: number; sec125?: number; afterTax?: number
  fed?: number; state?: number; local?: number
  matchPct?: number; matchUpToPct?: number; hsaEmployer?: number
  k401Account?: UUID | null; hsaAccount?: UUID | null
  /** this paycheck is the spouse's or partner's: the workplace-plan limit is per person, so it is counted against their own */
  partner?: boolean
  ytd?: { asOf: ISODate; gross?: number | null; k401?: number | null; roth401k?: number | null; hsa?: number | null; sec125?: number | null; fed?: number | null; state?: number | null; local?: number | null } | null
}
/** How an investment or retirement account is taxed (0.39.0): pre-tax workplace plan, Roth workplace plan, traditional IRA, Roth IRA, HSA, an
 *  ordinary taxable account, or something else (a 529, an annuity) that the planner treats as taxable. */
export type AcctTaxType = 'k401' | 'roth401k' | 'ira' | 'rothIra' | 'hsa' | 'taxable' | 'other'
export const ACCT_TAX_LABEL: Record<AcctTaxType, string> = { k401: 'Workplace plan, pre-tax (401(k), 403(b), 457, TSP)', roth401k: 'Workplace plan, Roth', ira: 'Traditional IRA', rothIra: 'Roth IRA', hsa: 'HSA', taxable: 'Taxable account', other: 'Other (529, annuity)' }
/** The five groups a target mix is set in (0.39.0, lib/allocation.ts). */
export type AllocGroup = 'stocks' | 'bonds' | 'cash' | 'real_estate' | 'other'
export interface InvestSettings {
  acctType?: Record<UUID, AcctTaxType>            // only the accounts the household changed; the rest are worked out from the account's name and kind
  hsaCoverage?: 'self' | 'family'                 // which HSA limit applies (default self-only)
  targets?: Partial<Record<AllocGroup, number>>   // the target mix in percent, adding up to 100
  assumptions?: Partial<Record<AllocGroup, { ret: number; vol: number }>>   // yearly return and volatility, decimals — planning assumptions, editable
}
/** What 'Apply this plan' wrote (0.20.0), so other pages agree with the Plan view and a re-apply replaces rather than adds. */
export interface AppliedPlan { scenarioId?: string | null; name?: string | null; assumptions: Record<string, unknown>; appliedAt: string; debtExtra: number; goalExtra: Record<string, number>; retireExtra: number; strategy?: 'avalanche' | 'snowball' }
/** A Transactions filter preset pinned above the ledger. */
export interface SavedView { id: string; name: string; range: 'period' | '30' | 'month' | '90' | 'all'; kind: 'all' | 'expense' | 'income' | 'transfer' | 'uncat' | 'out'; account_id?: string | null; tag?: string | null; q?: string | null }
export interface NotifyPrefs { push?: boolean; email?: boolean; email_to?: string | null; bills?: boolean; low_cash?: boolean; large?: number | null; paycheck?: boolean; sync?: boolean; digest?: boolean; quiet_from?: number; quiet_to?: number
  /** 0.21.0: subscription or bill price went up; a new charge repeating three months running; an account not reconciled for 35 days */
  price_rise?: boolean; new_recurring?: boolean; reconcile?: boolean; revalue?: boolean   // 0.24.0: a property or vehicle value a quarter old
  /** 0.21.0: per-member channels, keyed by user id; unset fields fall back to the household switches above */
  members?: Record<string, MemberNotify> }
export interface MemberNotify { push?: boolean; email?: boolean; email_to?: string | null; digest?: boolean; kinds?: string[] | null }
/** A guaranteed income line in retirement (0.20.0): Social Security or a pension — monthly amount in today's dollars from a start age. */
export interface Pension { id: string; name: string; monthly: number; startAge: number; cola?: boolean }
export interface RetirementInputs {
  /** 0.39.0 — what the planner follows on its own (all default on except `followMix`): `autoContribution` = the yearly contribution is what the
   *  paychecks and transfers actually put in (plus any Plan extra) instead of the typed number; `autoIncome` = "income today" is the gross pay on the
   *  pay schedules; `followMix` = expected return and volatility come from the actual mix (lib/allocation.ts); `countTaxes` = "income wanted" is
   *  after tax and the plan pays income tax on its withdrawals (lib/retirementTax.ts). `taxByAge` is worked out, never saved: the tax each year. */
  autoContribution?: boolean; autoIncome?: boolean; followMix?: boolean; countTaxes?: boolean; taxByAge?: Record<number, number>
  currentAge: number; retireAge: number; lifeExpectancy: number; annualContribution: number; expectedReturn: number; inflation: number; returnStdDev: number; desiredIncome: number
  /** Social Security, $/yr in today's dollars (kept for compatibility; ssMonthly wins when set) */
  socialSecurity: number; currentIncome: number
  /** 0.20.0: Social Security as the SSA statement shows it — ssMonthly is the monthly benefit at full retirement age (by birth year, worked out from
   *  currentAge: 67 for 1960 or later, 66 to 66 and 10 months for 1943–1959; since 0.25.1 the claiming age ssStartAge scales it — 70% at 62 … 124% at 70
   *  when it is 67, lib/retirement.ts ssClaimFactor / fullRetirementAge) — plus any pensions;
   *  ssHaircut = the share of the benefit to assume is NOT paid (0.25 = plan on 75%) */
  ssMonthly?: number | null; ssStartAge?: number | null; ssHaircut?: number; pensions?: Pension[]
}
export interface PayeeRule { id: string; pattern: string; match: 'contains' | 'starts' | 'exact' | 'regex'; category_id?: string | null; account_id?: string | null; rename?: string | null; exclude_from_budget?: boolean; kind?: 'expense' | 'income' | null; tags?: string[] | null; review?: boolean; goal_id?: string | null; enabled: boolean; hits?: number; created_at?: string; source?: 'manual' | 'learned' }
export interface ImportLog { at: string; file: string; format: 'csv' | 'ofx' | 'qif'; account_id: string; rows: number; added: number; skipped: number; balance?: number | null; /** 0.24.0: a move from another app — its name and how many accounts the file covered */ source?: string; accounts?: number }
export const SETTINGS_DEFAULTS: Settings = { periodType: 'month', periodAnchor: null, semimonthlyDays: [1, 15], reserveFloor: 0, runwayGreen: 6, runwayYellow: 3, dueSoonDays: 7, budgetCritPct: 10, savingsTargetPct: 20, includeRetirementInCash: false, payFrequencyDefault: 'biweekly' }

export type Collection = 'balances' | 'scores' | 'lots' | 'insurance' | 'estate' | 'comments' | 'scenarios' | 'splits' | 'attachments' | 'accounts' | 'statements' | 'categories' | 'paySchedules' | 'periods' | 'lines' | 'transactions' | 'recurring' | 'occurrences' | 'goals' | 'contributions' | 'planned' | 'snapshots' | 'hardship' | 'emailItems' | 'holdings' | 'reconciliations' | 'forecasts'
export const TABLE: Record<Collection, string> = { balances: 'balance_history', scores: 'credit_scores', lots: 'holding_lots', insurance: 'insurance_policies', estate: 'estate_items', comments: 'transaction_comments', scenarios: 'scenarios', splits: 'transaction_splits', attachments: 'attachments', accounts: 'accounts', statements: 'statements', categories: 'categories', paySchedules: 'pay_schedules', periods: 'budget_periods', lines: 'budget_lines', transactions: 'transactions', recurring: 'recurring', occurrences: 'bill_occurrences', goals: 'goals', contributions: 'goal_contributions', planned: 'planned_items', snapshots: 'net_worth_snapshots', hardship: 'hardship_outreach', emailItems: 'email_items', holdings: 'holdings', reconciliations: 'reconciliations', forecasts: 'forecast_snapshots' }
export interface Data {
  accounts: Account[]; statements: Statement[]; categories: Category[]; paySchedules: PaySchedule[]; periods: BudgetPeriod[]; lines: BudgetLine[]
  transactions: Transaction[]; splits: TransactionSplit[]; attachments: Attachment[]; comments: TransactionComment[]; scenarios: Scenario[]; recurring: Recurring[]; occurrences: BillOccurrence[]; goals: Goal[]; contributions: GoalContribution[]
  planned: PlannedItem[]; snapshots: NetWorthSnapshot[]; forecasts: ForecastSnapshot[]; hardship: Hardship[]; emailItems: EmailItem[]; holdings: Holding[]; reconciliations: Reconciliation[]
  lots: HoldingLot[]; insurance: InsurancePolicy[]; estate: EstateItem[]; balances: BalancePoint[]; scores: CreditScore[]
  /** immutable cash-operations audit trail, newest first */
  audit: AuditEvent[]
  emailLedger: EmailLedgerRow[]; members: Member[]; invites: Invite[]; activity: ActivityRow[]
  /** transactions merged into another one (duplicate_of set) — kept for review and undo, excluded from all calculations */
  duplicates: Transaction[]
  /** 0.28.0: accounts left out of the figures and everything that sits on them — set by the store (lib/leftOut.ts), never saved */
  off?: OffBooks
}
/** What a left-out account takes with it: its own rows only. Nothing here is counted or listed outside the Accounts page. */
export interface OffBooks { accounts: Account[]; transactions: Transaction[]; duplicates: Transaction[]; recurring: Recurring[]; paySchedules: PaySchedule[]; statements: Statement[]; balances: BalancePoint[]; holdings: Holding[]; reconciliations: Reconciliation[]; goals: Goal[]; emailItems: EmailItem[]; hardship: Hardship[] }
export const emptyData = (): Data => ({ forecasts: [], balances: [], scores: [], lots: [], insurance: [], estate: [], comments: [], scenarios: [], splits: [], attachments: [], duplicates: [], reconciliations: [], audit: [], accounts: [], statements: [], categories: [], paySchedules: [], periods: [], lines: [], transactions: [], recurring: [], occurrences: [], goals: [], contributions: [], planned: [], snapshots: [], hardship: [], emailItems: [], holdings: [], emailLedger: [], members: [], invites: [], activity: [] })
export type RowOf<C extends Collection> = Data[C][number]
