// Utils
import { resolveRate } from './utils'

// Types
import type {
  BillingTier,
  Client,
  DraftLineItem,
  TimeEntryWithProject,
} from '../types/database'

export type ClientBillingInfo = Pick<
  Client,
  | 'retainer_enabled'
  | 'retainer_hours_per_month'
  | 'retainer_hourly_rate'
  | 'retainer_overage_rate'
  | 'default_hourly_rate'
  | 'bill_in_15_min_increments'
>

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
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

function roundHours(value: number): number {
  return Math.round(value * 100) / 100
}

const INCREMENT_SECONDS = 15 * 60
const INCREMENT_GRACE_SECONDS = 2 * 60

/** Rounds up to 15-minute blocks; up to 2 minutes into a block is not billed. */
export function roundToBillingIncrement(seconds: number): number {
  const billable = seconds - INCREMENT_GRACE_SECONDS
  if (billable <= 0) return 0
  return Math.ceil(billable / INCREMENT_SECONDS) * INCREMENT_SECONDS
}

function billableSeconds(
  entry: TimeEntryWithProject,
  client?: ClientBillingInfo,
): number {
  return client?.bill_in_15_min_increments
    ? roundToBillingIncrement(entry.duration_seconds)
    : entry.duration_seconds
}

export function hasRetainerBilling(client: ClientBillingInfo): boolean {
  return (
    client.retainer_enabled &&
    client.retainer_hours_per_month != null &&
    client.retainer_hours_per_month > 0 &&
    client.retainer_hourly_rate != null &&
    client.retainer_overage_rate != null
  )
}

export function billTimeEntries(
  entries: TimeEntryWithProject[],
  client?: ClientBillingInfo,
): BilledSegment[] {
  const billable = entries.filter((entry) => entry.billable)
  if (billable.length === 0) return []

  if (client && hasRetainerBilling(client)) {
    return billWithRetainer(billable, client)
  }

  return billable.map((entry) => {
    const hours = billableSeconds(entry, client) / 3600
    const rate = resolveRate(
      entry.projects.hourly_rate,
      entry.projects.clients.default_hourly_rate,
    )

    return {
      entry_id: entry.id,
      project_id: entry.project_id,
      project_name: entry.projects.name,
      entry_description: entry.description,
      hours,
      actual_hours: entry.duration_seconds / 3600,
      rate,
      amount: hours * rate,
      tier: 'standard' as const,
    }
  })
}

function billWithRetainer(
  entries: TimeEntryWithProject[],
  client: ClientBillingInfo,
): BilledSegment[] {
  const retainerHours = client.retainer_hours_per_month!
  const retainerRate = client.retainer_hourly_rate!
  const overageRate = client.retainer_overage_rate!
  let retainerRemaining = retainerHours
  const segments: BilledSegment[] = []

  const sorted = [...entries].sort(
    (a, b) =>
      new Date(a.started_at).getTime() - new Date(b.started_at).getTime(),
  )

  for (const entry of sorted) {
    const totalHours = billableSeconds(entry, client) / 3600
    const actualHours = entry.duration_seconds / 3600
    const retainerPortion = Math.min(totalHours, retainerRemaining)
    const overagePortion = totalHours - retainerPortion
    retainerRemaining -= retainerPortion

    if (retainerPortion > 0) {
      segments.push({
        entry_id: entry.id,
        project_id: entry.project_id,
        project_name: entry.projects.name,
        entry_description: entry.description,
        hours: retainerPortion,
        actual_hours: actualHours * (retainerPortion / totalHours),
        rate: retainerRate,
        amount: retainerPortion * retainerRate,
        tier: 'retainer',
      })
    }

    if (overagePortion > 0) {
      segments.push({
        entry_id: entry.id,
        project_id: entry.project_id,
        project_name: entry.projects.name,
        entry_description: entry.description,
        hours: overagePortion,
        actual_hours: actualHours * (overagePortion / totalHours),
        rate: overageRate,
        amount: overagePortion * overageRate,
        tier: 'overage',
      })
    }
  }

  return segments
}

const SUMMARY_LINE_ITEM_LABELS: Record<BillingTier, string> = {
  standard: '',
  retainer: 'Retainer',
  overage: 'Overage',
}

export function summaryLineItemDescription(tier: BillingTier): string {
  return SUMMARY_LINE_ITEM_LABELS[tier]
}

export function segmentsToLineItems(segments: BilledSegment[]): DraftLineItem[] {
  const groups = new Map<string, DraftLineItem>()

  for (const segment of segments) {
    const key = `${segment.project_id}:${segment.rate}:${segment.tier}`
    const existing = groups.get(key)
    if (existing) {
      existing.hours += segment.hours
      existing.actual_hours += segment.actual_hours
      existing.amount += segment.amount
      if (!existing.time_entry_ids.includes(segment.entry_id)) {
        existing.time_entry_ids.push(segment.entry_id)
      }
    } else {
      groups.set(key, {
        project_id: segment.project_id,
        project_name: segment.project_name,
        description: summaryLineItemDescription(segment.tier),
        hours: segment.hours,
        actual_hours: segment.actual_hours,
        rate: segment.rate,
        amount: segment.amount,
        time_entry_ids: [segment.entry_id],
        tier: segment.tier,
      })
    }
  }

  return Array.from(groups.values()).map((item) => ({
    project_id: item.project_id,
    project_name: item.project_name,
    description: item.description,
    hours: roundHours(item.hours),
    actual_hours: roundHours(item.actual_hours),
    rate: item.rate,
    amount: roundMoney(item.amount),
    time_entry_ids: item.time_entry_ids,
    tier: item.tier,
  }))
}

export function groupEntriesIntoLineItems(
  entries: TimeEntryWithProject[],
  client?: ClientBillingInfo,
): DraftLineItem[] {
  return segmentsToLineItems(billTimeEntries(entries, client))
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

export interface RetainerUsageSummary {
  clientId: string
  clientName: string
  allowanceHours: number
  retainerHoursUsed: number
  overageHoursUsed: number
  retainerHoursRemaining: number
  retainerRate: number
  overageRate: number
}

export function emptyRetainerSummary(
  client: ClientBillingInfo & Pick<Client, 'id' | 'name'>,
): RetainerUsageSummary | null {
  if (!hasRetainerBilling(client)) return null

  const allowanceHours = client.retainer_hours_per_month!

  return {
    clientId: client.id,
    clientName: client.name,
    allowanceHours,
    retainerHoursUsed: 0,
    overageHoursUsed: 0,
    retainerHoursRemaining: allowanceHours,
    retainerRate: client.retainer_hourly_rate!,
    overageRate: client.retainer_overage_rate!,
  }
}

export function summarizeRetainerUsage(
  entries: TimeEntryWithProject[],
): RetainerUsageSummary[] {
  const byClient = new Map<string, TimeEntryWithProject[]>()

  for (const entry of entries) {
    if (!entry.billable) continue
    const clientId = entry.projects.client_id
    const group = byClient.get(clientId) ?? []
    group.push(entry)
    byClient.set(clientId, group)
  }

  const summaries: RetainerUsageSummary[] = []

  for (const clientEntries of byClient.values()) {
    const client = clientEntries[0].projects.clients
    if (!hasRetainerBilling(client)) continue

    const allowanceHours = client.retainer_hours_per_month!
    const segments = billTimeEntries(clientEntries, client)

    let retainerHoursUsed = 0
    let overageHoursUsed = 0
    for (const segment of segments) {
      if (segment.tier === 'retainer') retainerHoursUsed += segment.hours
      if (segment.tier === 'overage') overageHoursUsed += segment.hours
    }

    retainerHoursUsed = roundHours(retainerHoursUsed)
    overageHoursUsed = roundHours(overageHoursUsed)

    summaries.push({
      clientId: client.id,
      clientName: client.name,
      allowanceHours,
      retainerHoursUsed,
      overageHoursUsed,
      retainerHoursRemaining: roundHours(
        Math.max(0, allowanceHours - retainerHoursUsed),
      ),
      retainerRate: client.retainer_hourly_rate!,
      overageRate: client.retainer_overage_rate!,
    })
  }

  return summaries.sort((a, b) => a.clientName.localeCompare(b.clientName))
}

export function totalRevenueFromEntries(
  entries: TimeEntryWithProject[],
): number {
  const byClient = new Map<string, TimeEntryWithProject[]>()

  for (const entry of entries) {
    if (!entry.billable) continue
    const clientId = entry.projects.client_id
    const group = byClient.get(clientId) ?? []
    group.push(entry)
    byClient.set(clientId, group)
  }

  let revenue = 0
  for (const clientEntries of byClient.values()) {
    const client = clientEntries[0].projects.clients
    revenue += billTimeEntries(clientEntries, client).reduce(
      (sum, segment) => sum + segment.amount,
      0,
    )
  }

  return roundMoney(revenue)
}

export function billEntriesForReport(
  entries: TimeEntryWithProject[],
): Map<string, BilledSegment[]> {
  const byClient = new Map<string, TimeEntryWithProject[]>()

  for (const entry of entries) {
    if (!entry.billable) continue
    const clientId = entry.projects.client_id
    const group = byClient.get(clientId) ?? []
    group.push(entry)
    byClient.set(clientId, group)
  }

  const segmentsByEntryId = new Map<string, BilledSegment[]>()

  for (const clientEntries of byClient.values()) {
    const client = clientEntries[0].projects.clients
    for (const segment of billTimeEntries(clientEntries, client)) {
      const existing = segmentsByEntryId.get(segment.entry_id) ?? []
      existing.push(segment)
      segmentsByEntryId.set(segment.entry_id, existing)
    }
  }

  return segmentsByEntryId
}
