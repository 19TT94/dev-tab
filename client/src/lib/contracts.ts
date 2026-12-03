// Utils
import { formatCurrency } from './utils'

// Types
import type { ClientContract, ContractInput, ContractWithUsage } from '../types/database'

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-01$/

/** Months are stored as the first day of the month, 'YYYY-MM-01'. */
export function previousMonth(month: string): string {
  const [year, value] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, value - 2, 1))
  return date.toISOString().slice(0, 10)
}

export function formatContractMonth(month: string): string {
  return new Date(`${month}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function describeTerms(contract: ClientContract): string {
  const flat = contract.flat_fee != null
  const parts = flat
    ? [
        `${formatCurrency(contract.flat_fee!)}/mo flat`,
        `${contract.monthly_hours} hrs included`,
        `${formatCurrency(contract.overage_rate!)}/hr over`,
      ]
    : [`${formatCurrency(contract.rate)}/hr`]
  if (!flat && contract.monthly_hours != null) {
    parts.push(
      `${contract.monthly_hours} hr/mo${contract.is_retainer ? ' retainer' : ''}`,
      `${formatCurrency(contract.overage_rate!)}/hr over`,
    )
  }
  if (contract.bill_in_15_min_increments) parts.push('15-min increments')
  return parts.join(' · ')
}

export function isContractLocked(contract: ContractWithUsage): boolean {
  return contract.last_priced_month !== null
}

/** Only the newest contract can be deleted, so months never get a gap. */
export function isNewestContract(
  contract: ContractWithUsage,
  existing: ContractWithUsage[],
): boolean {
  return existing.every((c) => c.start_month <= contract.start_month)
}

/** Supabase query errors are plain objects, so `instanceof Error` is not enough. */
export function errorMessage(cause: unknown, fallback: string): string {
  const message = (cause as { message?: unknown } | null)?.message
  return typeof message === 'string' && message ? message : fallback
}

/**
 * Returns why a contract can't be saved, or null. `existing` holds the client's
 * contracts; pass `editingId` when changing one of them.
 */
export function validateContract(
  input: ContractInput,
  existing: ContractWithUsage[],
  editingId?: string,
): string | null {
  const { monthly_hours: hours, overage_rate: overage } = input

  if (!input.start_month) return 'Choose a start month.'
  // Browsers without a month picker give a free text field.
  if (!MONTH_PATTERN.test(input.start_month)) return 'Enter the start month as YYYY-MM.'
  const fee = input.flat_fee
  if (fee != null && !Number.isFinite(fee)) return 'Enter a monthly fee.'
  if (!Number.isFinite(input.rate)) return 'Enter a rate.'
  if (input.rate < 0 || (fee ?? 0) < 0 || (overage ?? 0) < 0) return 'Rates cannot be negative.'
  if (input.is_retainer && hours == null) return 'A retainer needs retainer hours.'
  if (hours != null && hours <= 0) return 'Retainer hours must be more than 0.'
  if (hours != null && overage == null) return 'Retainer hours need an overage rate.'

  const sorted = [...existing].sort((a, b) => a.start_month.localeCompare(b.start_month))
  const editingIndex = sorted.findIndex((c) => c.id === editingId)

  if (editingIndex !== -1) {
    const current = sorted[editingIndex]
    if (isContractLocked(current)) return 'This contract is locked: invoices use it.'

    const before = sorted[editingIndex - 1]
    const after = sorted[editingIndex + 1]
    if (before && input.start_month <= before.start_month) {
      return 'It must start after the previous contract.'
    }
    if (before?.last_priced_month && input.start_month <= before.last_priced_month) {
      return 'It must start after the last invoiced month.'
    }
    if (after && input.start_month >= after.start_month) {
      return 'It must start before the next contract.'
    }
    return null
  }

  const latest = sorted[sorted.length - 1]
  if (!latest) return null

  if (input.start_month <= latest.start_month) {
    return 'A new contract must start after the latest one.'
  }
  if (latest.last_priced_month && input.start_month <= latest.last_priced_month) {
    return 'It must start after the last invoiced month.'
  }
  if (latest.end_month && input.start_month <= latest.end_month) {
    return 'These months overlap another contract.'
  }
  return null
}
