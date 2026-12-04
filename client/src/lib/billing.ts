// Utils
import { describeTerms, formatContractMonth } from './contracts'
import { toDateInputValue } from './dateUtils'
import { formatCurrency } from './utils'

// Types
import type {
  BillingTier,
  ClientContract,
  DraftLineItem,
  Invoice,
  TimeEntryWithProject,
  UnbilledMonth,
} from '../types/database'

export interface BilledSegment {
  entry_id: string
  project_id: string
  project_name: string
  entry_description: string | null
  hours: number
  actual_hours: number
  rate: number
  amount: number
  tier: BillingTier
  /** Covered by a flat fee, so the hours carry no amount of their own. */
  included?: boolean
}

export type InvoicedPeriod = Pick<Invoice, 'client_id' | 'period_start' | 'period_end'>

export interface BillingData {
  contracts: ClientContract[]
  unbilledMonths: Pick<UnbilledMonth, 'client_id' | 'month'>[]
  invoices: InvoicedPeriod[]
}

export interface BillingInput extends BillingData {
  /** Every billable entry in the whole months touched by the range: they share the allowance. */
  entries: TimeEntryWithProject[]
  /** Inclusive local dates, 'YYYY-MM-DD'. */
  from: string
  to: string
  today?: string
  clientId?: string
  /** Narrows what is shown; a retainer shortfall belongs to no project, so it is left out. */
  projectId?: string
}

export interface MonthSummary {
  clientId: string
  month: string
  contract: ClientContract
  /** Hours within the monthly allowance, or all hours when there is no limit. */
  hoursUsed: number
  overageHours: number
  shortfallHours: number
  amount: number
  notBilled: boolean
}

export interface UsageSummary {
  key: string
  title: string
  terms: string
  usage: string
  amount: number
  /** Share of the monthly hours used, 0–100; null when there is no limit. */
  usedPercent: number | null
  overPercent: number
}

export interface BillingResult {
  segments: Map<string, BilledSegment[]>
  /** Entry ids with no contract covering their work date. */
  uncovered: Set<string>
  /** Entry ids in a month marked not billed. */
  notBilled: Set<string>
  months: MonthSummary[]
  revenue: number
}

interface MonthBill {
  clientId: string
  month: string
  contract: ClientContract
  segments: BilledSegment[]
  shortfallHours: number
  /** A flat fee owed for this month; 0 otherwise. */
  fee: number
  notBilled: boolean
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

const roundHours = roundMoney

const INCREMENT_SECONDS = 15 * 60
const INCREMENT_GRACE_SECONDS = 2 * 60

/** Rounds up to 15-minute blocks; up to 2 minutes into a block is not billed. */
export function roundToBillingIncrement(seconds: number): number {
  const billable = seconds - INCREMENT_GRACE_SECONDS
  if (billable <= 0) return 0
  return Math.ceil(billable / INCREMENT_SECONDS) * INCREMENT_SECONDS
}

/** The local calendar month of a timestamp or date, as 'YYYY-MM-01'. */
export function monthOf(value: string): string {
  const date = value.length === 10 ? value : toDateInputValue(new Date(value))
  return `${date.slice(0, 7)}-01`
}

export function nextMonth(month: string): string {
  const [year, value] = month.split('-').map(Number)
  return new Date(Date.UTC(year, value, 1)).toISOString().slice(0, 10)
}

export function lastDayOfMonth(month: string): string {
  const [year, value] = month.split('-').map(Number)
  return new Date(Date.UTC(year, value, 0)).toISOString().slice(0, 10)
}

export function contractFor(
  contracts: ClientContract[],
  clientId: string,
  month: string,
): ClientContract | undefined {
  return contracts.find(
    (c) =>
      c.client_id === clientId &&
      c.start_month <= month &&
      (c.end_month === null || month <= c.end_month),
  )
}

export function isMonthInvoiced(
  invoices: InvoicedPeriod[],
  clientId: string,
  month: string,
): boolean {
  return invoices.some(
    (i) =>
      i.client_id === clientId &&
      monthOf(i.period_start) <= month &&
      month <= monthOf(i.period_end),
  )
}

/**
 * Splits one month's entries across the allowance, earliest work first. On a
 * month already charged, invoiced work keeps its place ahead of later additions.
 */
function priceMonth(
  entries: TimeEntryWithProject[],
  contract: ClientContract,
  charged: boolean,
): BilledSegment[] {
  const added = (e: TimeEntryWithProject) => (charged && !e.invoice_id ? 1 : 0)
  const sorted = [...entries].sort(
    (a, b) =>
      added(a) - added(b) ||
      new Date(a.started_at).getTime() - new Date(b.started_at).getTime(),
  )
  let remaining = contract.monthly_hours ?? Infinity
  const segments: BilledSegment[] = []

  for (const entry of sorted) {
    const total =
      (contract.bill_in_15_min_increments
        ? roundToBillingIncrement(entry.duration_seconds)
        : entry.duration_seconds) / 3600
    const within = Math.min(total, remaining)
    remaining -= within

    const add = (hours: number, rate: number, tier: BillingTier) => {
      segments.push({
        entry_id: entry.id,
        project_id: entry.project_id,
        project_name: entry.projects.name,
        entry_description: entry.description,
        hours,
        actual_hours: (entry.duration_seconds / 3600) * (total ? hours / total : 1),
        rate,
        amount: hours * rate,
        tier,
        ...(contract.flat_fee != null && tier === 'retainer' && { included: true }),
      })
    }

    // An entry rounded down to nothing still gets a segment, so it is invoiced.
    if (within > 0 || total === 0) {
      add(within, contract.rate, contract.monthly_hours == null ? 'standard' : 'retainer')
    }
    if (total - within > 0) add(total - within, contract.overage_rate!, 'overage')
  }

  return segments
}

function billMonths(input: BillingInput) {
  const today = input.today ?? toDateInputValue(new Date())
  const firstMonth = monthOf(input.from)
  const lastMonth = monthOf(input.to)
  const uncovered = new Set<string>()
  const notBilled = new Set<string>()

  const byClientMonth = new Map<string, TimeEntryWithProject[]>()
  for (const entry of input.entries) {
    const clientId = entry.projects.client_id
    const month = monthOf(entry.started_at)
    if (!entry.billable || month < firstMonth || month > lastMonth) continue
    if (input.clientId && clientId !== input.clientId) continue
    const key = `${clientId}|${month}`
    byClientMonth.set(key, [...(byClientMonth.get(key) ?? []), entry])
  }

  // Retainer months are owed even without time, once the month has started.
  for (const contract of input.contracts) {
    if (!contract.is_retainer) continue
    if (input.clientId && contract.client_id !== input.clientId) continue
    let month = contract.start_month > firstMonth ? contract.start_month : firstMonth
    const end = [lastMonth, monthOf(today), contract.end_month ?? lastMonth].sort()[0]
    for (; month <= end; month = nextMonth(month)) {
      const key = `${contract.client_id}|${month}`
      if (!byClientMonth.has(key)) byClientMonth.set(key, [])
    }
  }

  const bills: MonthBill[] = []
  for (const [key, entries] of byClientMonth) {
    const [clientId, month] = key.split('|')
    const contract = contractFor(input.contracts, clientId, month)
    if (!contract) {
      entries.forEach((e) => uncovered.add(e.id))
      continue
    }
    const skipped = input.unbilledMonths.some(
      (u) => u.client_id === clientId && u.month === month,
    )
    if (skipped) entries.forEach((e) => notBilled.add(e.id))
    const segments = skipped
      ? []
      : priceMonth(entries, contract, isMonthInvoiced(input.invoices, clientId, month))

    // The minimum applies only when the range reaches the end of the month (or today).
    const monthEnd = lastDayOfMonth(month)
    const owesMinimum =
      contract.is_retainer &&
      !skipped &&
      month <= monthOf(today) &&
      input.from <= month &&
      input.to >= (today < monthEnd ? today : monthEnd)
    const used = segments
      .filter((s) => s.tier === 'retainer')
      .reduce((sum, s) => sum + s.hours, 0)
    const flat = contract.flat_fee != null
    const shortfallHours = owesMinimum && !flat ? roundHours(contract.monthly_hours! - used) : 0
    const fee = owesMinimum && flat ? contract.flat_fee! : 0

    bills.push({ clientId, month, contract, segments, shortfallHours, fee, notBilled: skipped })
  }

  bills.sort((a, b) => a.month.localeCompare(b.month) || a.clientId.localeCompare(b.clientId))
  return { bills, uncovered, notBilled }
}

/** Groups a month's segments and shortfall into the lines an invoice would carry. */
function monthLines(
  bill: MonthBill,
  segments: BilledSegment[],
  shortfallHours: number,
  fee: number,
) {
  const groups = new Map<string, DraftLineItem>()

  for (const segment of segments) {
    if (segment.included) continue
    const key = `${segment.project_id}:${segment.rate}:${segment.tier}`
    const line = groups.get(key) ?? {
      project_id: segment.project_id,
      project_name: segment.project_name,
      description: SUMMARY_LINE_ITEM_LABELS[segment.tier],
      hours: 0,
      actual_hours: 0,
      rate: segment.rate,
      amount: 0,
      time_entry_ids: [],
      tier: segment.tier,
      contract_id: bill.contract.id,
    }
    line.hours += segment.hours
    line.actual_hours += segment.actual_hours
    line.amount += segment.amount
    if (!line.time_entry_ids.includes(segment.entry_id)) {
      line.time_entry_ids.push(segment.entry_id)
    }
    groups.set(key, line)
  }

  const lines = [...groups.values()].map((line) => ({
    ...line,
    hours: roundHours(line.hours),
    actual_hours: roundHours(line.actual_hours),
    amount: roundMoney(line.amount),
  }))

  if (fee > 0) {
    lines.unshift({
      project_id: null,
      project_name: 'Retainer',
      description: `Retainer — ${formatContractMonth(bill.month)} (includes ${bill.contract.monthly_hours} hours)`,
      hours: 1,
      actual_hours: 0,
      rate: fee,
      amount: fee,
      time_entry_ids: [],
      tier: 'retainer',
      contract_id: bill.contract.id,
      is_flat_fee: true,
    })
  }

  if (shortfallHours > 0) {
    lines.push({
      project_id: null,
      project_name: 'Retainer',
      description: `Retainer minimum — ${formatContractMonth(bill.month)}`,
      hours: shortfallHours,
      actual_hours: 0,
      rate: bill.contract.rate,
      amount: roundMoney(shortfallHours * bill.contract.rate),
      time_entry_ids: [],
      tier: 'retainer',
      contract_id: bill.contract.id,
    })
  }

  return lines
}

const SUMMARY_LINE_ITEM_LABELS: Record<BillingTier, string> = {
  standard: '',
  retainer: 'Retainer',
  overage: 'Overage',
}

const sumAmounts = (lines: { amount: number }[]) =>
  roundMoney(lines.reduce((sum, line) => sum + line.amount, 0))

/** Prices a date range for reports and the dashboard, whether or not it was invoiced. */
export function billPeriod(input: BillingInput): BillingResult {
  const { bills, uncovered, notBilled } = billMonths(input)
  const entryById = new Map(input.entries.map((e) => [e.id, e]))
  const shown = (entryId: string) => {
    const entry = entryById.get(entryId)!
    const date = toDateInputValue(new Date(entry.started_at))
    return (
      date >= input.from &&
      date <= input.to &&
      (!input.projectId || entry.project_id === input.projectId)
    )
  }

  const segments = new Map<string, BilledSegment[]>()
  const months: MonthSummary[] = []
  let revenue = 0

  for (const bill of bills) {
    const visible = bill.segments.filter((s) => shown(s.entry_id))
    for (const segment of visible) {
      segments.set(segment.entry_id, [...(segments.get(segment.entry_id) ?? []), segment])
    }
    const shortfall = input.projectId ? 0 : bill.shortfallHours
    const fee = input.projectId ? 0 : bill.fee
    const amount = sumAmounts(monthLines(bill, visible, shortfall, fee))
    revenue += amount

    const hours = (overage: boolean) =>
      roundHours(
        visible
          .filter((s) => (s.tier === 'overage') === overage)
          .reduce((sum, s) => sum + s.hours, 0),
      )
    months.push({
      clientId: bill.clientId,
      month: bill.month,
      contract: bill.contract,
      hoursUsed: hours(false),
      overageHours: hours(true),
      shortfallHours: shortfall,
      amount,
      notBilled: bill.notBilled,
    })
  }

  return {
    segments,
    uncovered: new Set([...uncovered].filter(shown)),
    notBilled: new Set([...notBilled].filter(shown)),
    months,
    revenue: roundMoney(revenue),
  }
}

/**
 * Lines for a new invoice over whole months. Already invoiced entries still use
 * up the allowance but are not billed again, and neither is a retainer minimum.
 */
export function draftInvoice(input: BillingInput): {
  lines: DraftLineItem[]
  uncovered: number
  notBilled: number
} {
  const { bills, uncovered, notBilled } = billMonths(input)
  const open = new Set(input.entries.filter((e) => !e.invoice_id).map((e) => e.id))

  const lines = bills.flatMap((bill) => {
    const paid =
      bill.contract.is_retainer && isMonthInvoiced(input.invoices, bill.clientId, bill.month)
    const segments = bill.segments.filter(
      (s) => open.has(s.entry_id) && !(paid && s.tier === 'retainer'),
    )
    const lines = monthLines(bill, segments, paid ? 0 : bill.shortfallHours, paid ? 0 : bill.fee)

    // A retainer's overage invoice also claims the covered work. Left open, it would
    // fall behind the invoiced entries next time and be billed as overage again.
    const overage = lines.find((line) => line.tier === 'overage')
    if (overage && bill.contract.is_retainer) {
      const claimed = new Set(lines.flatMap((line) => line.time_entry_ids))
      const covered = new Set(
        bill.segments.map((s) => s.entry_id).filter((id) => open.has(id) && !claimed.has(id)),
      )
      overage.time_entry_ids.push(...covered)
    }
    return lines
  })

  const openCount = (ids: Set<string>) => [...ids].filter((id) => open.has(id)).length
  return { lines, uncovered: openCount(uncovered), notBilled: openCount(notBilled) }
}

/** The whole months an entry query must cover to price a date range. */
export function wholeMonths(from: string, to: string) {
  return { startDate: monthOf(from), endDate: lastDayOfMonth(monthOf(to)) }
}

export function entryBillableAmount(
  entry: TimeEntryWithProject,
  segments: BilledSegment[],
): number {
  return roundMoney(
    segments
      .filter((segment) => segment.entry_id === entry.id)
      .reduce((sum, segment) => sum + segment.amount, 0),
  )
}

/** A saved flat fee line: on a flat contract, only the fee has no project. */
export function isFlatFeeLine(item: {
  project_id: string | null
  client_contracts?: { flat_fee?: number | null } | null
}): boolean {
  return item.project_id === null && item.client_contracts?.flat_fee != null
}

/** True when a flat fee covers all of an entry's hours. */
export function isIncluded(segments: BilledSegment[]): boolean {
  return segments.length > 0 && segments.every((segment) => segment.included)
}

export function entryHasOverage(segments: BilledSegment[]): boolean {
  return segments.some((segment) => segment.tier === 'overage')
}

export function entryOverageSeconds(segments: BilledSegment[]): number {
  const hours = segments
    .filter((segment) => segment.tier === 'overage')
    .reduce((sum, segment) => sum + segment.hours, 0)

  return Math.round(hours * 3600)
}

export function isOverageLineItem(item: {
  tier?: BillingTier
  description: string
}): boolean {
  return (
    item.tier === 'overage' ||
    item.description === 'Overage' ||
    item.description.endsWith('— overage')
  )
}

/** One readable summary per client and month, for reports and the dashboard. */
export function usageSummaries(
  months: MonthSummary[],
  clientName: (clientId: string) => string,
): UsageSummary[] {
  return months.map((m) => {
    const { monthly_hours: limit, rate, overage_rate: overage, is_retainer } = m.contract
    const terms = [`${formatCurrency(rate)}/hr`]
    if (m.contract.flat_fee == null && limit != null) {
      terms.push(`${limit} hr/mo${is_retainer ? ' retainer' : ''}`, `${formatCurrency(overage!)}/hr over`)
    }
    const used =
      limit == null ? `${m.hoursUsed.toFixed(2)} hrs` : `${m.hoursUsed.toFixed(2)} of ${limit} hrs used`
    const over = m.overageHours > 0 ? ` · ${m.overageHours.toFixed(2)} hrs over` : ''
    const percent = (hours: number) => Math.min(100, (hours / limit!) * 100)

    return {
      key: `${m.clientId}|${m.month}`,
      title: `${clientName(m.clientId)} — ${formatContractMonth(m.month)}`,
      terms: m.contract.flat_fee != null ? describeTerms(m.contract) : terms.join(' · '),
      usage: m.notBilled ? 'Not billed' : `${used}${over}`,
      amount: m.amount,
      usedPercent: limit == null ? null : percent(m.hoursUsed),
      overPercent: limit == null ? 0 : percent(m.overageHours),
    }
  })
}
