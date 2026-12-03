import { describe, expect, it } from 'vitest'

// Utils
import { billPeriod, draftInvoice, usageSummaries } from '../billing'
import { buildReportPdfData } from '../reportPdf'
import { describeTerms, validateContract } from '../contracts'
import { makeContract, makeTimeEntry } from '../../test/fixtures'

// Types
import type { BillingInput } from '../billing'
import type { DraftLineItem, TimeEntryWithProject } from '../../types/database'

const entry = (id: string, day: number, hours: number, invoiceId: string | null = null) =>
  makeTimeEntry({
    id,
    invoice_id: invoiceId,
    started_at: new Date(2026, 5, day, 12).toISOString(),
    duration_seconds: hours * 3600,
  })

const flat = makeContract({
  is_retainer: true,
  monthly_hours: 6,
  rate: 0,
  flat_fee: 1000,
  overage_rate: 200,
})
const hourly = makeContract({ is_retainer: true, monthly_hours: 6, rate: 100, overage_rate: 200 })
const june = [{ client_id: 'client-1', period_start: '2026-06-01', period_end: '2026-06-30' }]

const input = (overrides: Partial<BillingInput> = {}): BillingInput => ({
  entries: [],
  contracts: [flat],
  unbilledMonths: [],
  invoices: [],
  from: '2026-06-01',
  to: '2026-06-30',
  today: '2026-07-02',
  ...overrides,
})

const summary = (lines: DraftLineItem[]) =>
  lines.map((l) => ({ hours: l.hours, amount: l.amount, ids: [...l.time_entry_ids].sort() }))

/** Marks every entry an invoice's lines claim, as saving the invoice does. */
const claim = (entries: TimeEntryWithProject[], lines: DraftLineItem[]) => {
  const ids = new Set(lines.flatMap((l) => l.time_entry_ids))
  return entries.map((e) => (ids.has(e.id) ? { ...e, invoice_id: 'overage-invoice' } : e))
}

describe('overage after a retainer was invoiced', () => {
  it.each([
    ['hourly', hourly],
    ['flat fee', flat],
  ])('1. %s: bills it once and claims every entry, with no $0 line', (_, contract) => {
    const entries = [entry('a', 5, 5), entry('b', 10, 3)]
    const first = draftInvoice(input({ contracts: [contract], entries, invoices: june }))

    expect(summary(first.lines)).toEqual([{ hours: 2, amount: 400, ids: ['a', 'b'] }])
    expect(
      draftInvoice(input({ contracts: [contract], entries: claim(entries, first.lines), invoices: june }))
        .lines,
    ).toEqual([])
  })

  it('2. bills only work added later, even when dated earlier', () => {
    const entries = [entry('a', 5, 5), entry('b', 10, 3)]
    const first = draftInvoice(input({ entries, invoices: june }))
    const later = [...claim(entries, first.lines), entry('late', 2, 1)]

    expect(summary(draftInvoice(input({ entries: later, invoices: june })).lines)).toEqual([
      { hours: 1, amount: 200, ids: ['late'] },
    ])
  })
})

describe('flat-fee retainer', () => {
  it('3. is one line from the 1st, with or without time, and is charged once', () => {
    const onTheFirst = input({ today: '2026-06-01' })
    expect(draftInvoice(onTheFirst).lines).toMatchObject([
      {
        description: 'Retainer — Jun 2026 (includes 6 hours)',
        hours: 1,
        rate: 1000,
        amount: 1000,
        project_id: null,
        time_entry_ids: [],
      },
    ])

    const withTime = draftInvoice(input({ entries: [entry('a', 1, 2)], today: '2026-06-02' }))
    expect(summary(withTime.lines)).toEqual([{ hours: 1, amount: 1000, ids: [] }])
    expect(draftInvoice({ ...onTheFirst, invoices: june }).lines).toEqual([])
  })

  it('4. bills only the overage once the retainer is invoiced', () => {
    const over = draftInvoice(input({ entries: [entry('a', 5, 8)], invoices: june }))
    expect(summary(over.lines)).toEqual([{ hours: 2, amount: 400, ids: ['a'] }])

    expect(draftInvoice(input({ entries: [entry('a', 5, 6)], invoices: june })).lines).toEqual([])
  })

  it('5. puts a skipped retainer and the overage on one invoice that claims everything', () => {
    const { lines } = draftInvoice(input({ entries: [entry('a', 5, 5), entry('b', 10, 3)] }))

    expect(lines.map((l) => l.amount).sort((x, y) => x - y)).toEqual([400, 1000])
    expect(lines.flatMap((l) => l.time_entry_ids).sort()).toEqual(['a', 'b'])
  })

  it('6. describes its terms and needs a fee, hours and an overage rate', () => {
    expect(describeTerms(flat)).toBe('$1,000.00/mo flat · 6 hrs included · $200.00/hr over')
    const valid = { ...flat, start_month: '2026-06-01' }
    expect(validateContract(valid, [])).toBeNull()
    expect(validateContract({ ...valid, flat_fee: Number.NaN }, [])).toBe('Enter a monthly fee.')
    expect(validateContract({ ...valid, monthly_hours: null }, [])).toBe(
      'A retainer needs retainer hours.',
    )
    expect(validateContract({ ...valid, overage_rate: null }, [])).toBe(
      'Retainer hours need an overage rate.',
    )
  })

  it('7. report rows say Included and total only the overage', () => {
    const entries = [entry('a', 5, 5), entry('b', 10, 3)]
    const report = buildReportPdfData({
      entries,
      segmentsByEntryId: billPeriod(input({ entries })).segments,
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      clientLabel: 'All clients',
      projectLabel: 'All projects',
      billableOnly: false,
      totalSeconds: 8 * 3600,
      billableSeconds: 8 * 3600,
    })

    expect(report.entries.map((e) => e.amount)).toEqual(['Included', '$400.00'])
    expect(report.revenue).toBe('$400.00')
  })

  it('8. screens show the fee plus overage, and nothing for a month not billed', () => {
    const usage = (overrides: Partial<BillingInput>) => {
      const priced = billPeriod(input(overrides))
      return { revenue: priced.revenue, ...usageSummaries(priced.months, () => 'Client')[0] }
    }

    expect(usage({ entries: [entry('a', 5, 8)] })).toMatchObject({
      revenue: 1400,
      amount: 1400,
      terms: describeTerms(flat),
      usage: '6.00 of 6 hrs used · 2.00 hrs over',
    })
    expect(usage({ today: '2026-06-01' })).toMatchObject({
      revenue: 1000,
      usage: '0.00 of 6 hrs used',
    })
    expect(
      usage({ unbilledMonths: [{ client_id: 'client-1', month: '2026-06-01' }] }),
    ).toMatchObject({ revenue: 0, usage: 'Not billed' })
  })

  it('9. leaves hourly retainers priced as before', () => {
    const entries = [entry('a', 5, 2)]
    const { lines } = draftInvoice(input({ contracts: [hourly], entries }))

    expect(lines.map((l) => l.amount)).toEqual([200, 400])
    expect(billPeriod(input({ contracts: [hourly], entries })).revenue).toBe(600)
  })
})
