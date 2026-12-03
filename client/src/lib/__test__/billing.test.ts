import { describe, expect, it } from 'vitest'

// Utils
import { billPeriod, draftInvoice } from '../billing'
import { makeContract, makeTimeEntry } from '../../test/fixtures'

// Types
import type { BillingInput } from '../billing'

/** An entry at a local date and time, so month edges don't depend on the time zone. */
const entry = (
  id: string,
  [month, day, hour]: [number, number, number],
  hours: number,
  projectId = 'project-1',
  invoiceId: string | null = null,
) => {
  const base = makeTimeEntry()
  return makeTimeEntry({
    id,
    project_id: projectId,
    invoice_id: invoiceId,
    started_at: new Date(2026, month - 1, day, hour).toISOString(),
    duration_seconds: hours * 3600,
    projects: { ...base.projects, id: projectId, name: projectId, hourly_rate: 999 },
  })
}

const input = (overrides: Partial<BillingInput> = {}): BillingInput => ({
  entries: [],
  contracts: [makeContract()],
  unbilledMonths: [],
  invoices: [],
  from: '2026-06-01',
  to: '2026-06-30',
  today: '2026-12-02',
  ...overrides,
})

const limited = (overrides = {}) =>
  makeContract({ monthly_hours: 10, overage_rate: 150, ...overrides })
const retainer = (overrides = {}) => limited({ is_retainer: true, ...overrides })
const charged = [{ client_id: 'client-1', period_start: '2026-06-01', period_end: '2026-06-30' }]
const amounts = (lines: { amount: number }[]) => lines.map((l) => l.amount)

describe('contract billing', () => {
  it('1. prices each entry by the contract covering its local work date', () => {
    const result = billPeriod(
      input({
        entries: [entry('may', [5, 31, 23], 1), entry('june', [6, 1, 1], 1)],
        contracts: [
          makeContract({ id: 'old', start_month: '2026-01-01', end_month: '2026-05-01' }),
          makeContract({ id: 'new', start_month: '2026-06-01', rate: 120 }),
        ],
        from: '2026-05-01',
      }),
    )
    expect(result.segments.get('may')![0].amount).toBe(100)
    expect(result.segments.get('june')![0].amount).toBe(120)
  })

  it('2. shares the monthly allowance across projects, earliest work first', () => {
    const result = billPeriod(
      input({
        entries: [entry('b', [6, 10, 9], 5, 'project-b'), entry('a', [6, 2, 9], 8, 'project-a')],
        contracts: [limited()],
      }),
    )
    expect(result.segments.get('a')!.map((s) => [s.hours, s.rate])).toEqual([[8, 100]])
    expect(result.segments.get('b')!.map((s) => [s.hours, s.rate])).toEqual([
      [2, 100],
      [3, 150],
    ])
  })

  it('3. resets the allowance each month without rollover', () => {
    const result = billPeriod(
      input({
        entries: [entry('june', [6, 2, 9], 12), entry('july', [7, 2, 9], 4)],
        contracts: [limited()],
        to: '2026-07-31',
      }),
    )
    expect(result.months.map((m) => [m.month, m.overageHours])).toEqual([
      ['2026-06-01', 2],
      ['2026-07-01', 0],
    ])
    expect(result.revenue).toBe(1000 + 300 + 400)
  })

  it('4. bills a retainer minimum, and only hours worked otherwise', () => {
    const entries = [entry('a', [6, 2, 9], 6)]
    const lines = draftInvoice(input({ entries, contracts: [retainer()] })).lines
    expect(amounts(lines)).toEqual([600, 400])
    expect(lines[1]).toMatchObject({ project_id: null, actual_hours: 0, time_entry_ids: [] })
    expect(amounts(draftInvoice(input({ entries, contracts: [limited()] })).lines)).toEqual([600])
    expect(amounts(draftInvoice(input({ contracts: [retainer()] })).lines)).toEqual([1000])
  })

  it('5. flags uncovered time and leaves it off the invoice', () => {
    const data = input({
      entries: [entry('may', [5, 2, 9], 1), entry('june', [6, 2, 9], 1)],
      from: '2026-05-01',
    })
    expect([...billPeriod(data).uncovered]).toEqual(['may'])
    expect(billPeriod(data).segments.has('may')).toBe(false)
    expect(draftInvoice(data).lines.flatMap((l) => l.time_entry_ids)).toEqual(['june'])
  })

  it('6. owes nothing for a month marked not billed', () => {
    const data = input({
      entries: [entry('june', [6, 2, 9], 2)],
      contracts: [retainer()],
      unbilledMonths: [{ client_id: 'client-1', month: '2026-06-01' }],
      to: '2026-07-31',
    })
    expect([...billPeriod(data).notBilled]).toEqual(['june'])
    expect(billPeriod(data).revenue).toBe(1000)
    expect(amounts(draftInvoice(data).lines)).toEqual([1000])
    expect(draftInvoice(data).lines.flatMap((l) => l.time_entry_ids)).toEqual([])
  })

  it('7. charges a retainer month once; late time bills only past the allowance', () => {
    const contracts = [retainer()]
    expect(draftInvoice(input({ contracts, invoices: charged })).lines).toEqual([])

    const early = entry('early', [6, 2, 9], 8, 'project-1', 'invoice-1')
    const late = entry('late', [6, 20, 9], 5)
    const lines = draftInvoice(input({ contracts, invoices: charged, entries: [early, late] })).lines
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ hours: 3, rate: 150, amount: 450, time_entry_ids: ['late'] })

    const hourly = draftInvoice(input({ contracts: [limited()], invoices: charged, entries: [early, late] }))
    expect(amounts(hourly.lines)).toEqual([200, 450])
  })

  it('7. bills backdated late time on a charged month past the allowance', () => {
    const invoiced = entry('invoiced', [6, 20, 9], 10, 'project-1', 'invoice-1')
    const backdated = entry('backdated', [6, 2, 9], 3)
    const { lines } = draftInvoice(
      input({ contracts: [retainer()], invoices: charged, entries: [invoiced, backdated] }),
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ hours: 3, rate: 150, time_entry_ids: ['backdated'] })
  })

  it('8. records the pricing contract on every line', () => {
    const { lines } = draftInvoice(
      input({ entries: [entry('a', [6, 2, 9], 6)], contracts: [retainer({ id: 'k' })] }),
    )
    expect(lines.map((l) => l.contract_id)).toEqual(['k', 'k'])
  })

  it('9. summarizes each month and matches the invoice total', () => {
    const data = input({
      entries: [entry('may', [5, 2, 9], 1), entry('june', [6, 2, 9], 12.33)],
      contracts: [retainer()],
      from: '2026-05-01',
      to: '2026-07-31',
    })
    const report = billPeriod(data)
    const invoiced = amounts(draftInvoice(data).lines).reduce((a, b) => a + b, 0)
    expect(report.revenue).toBeCloseTo(invoiced, 2)
    expect(report.months.map((m) => [m.month, m.hoursUsed, m.overageHours])).toEqual([
      ['2026-06-01', 10, 2.33],
      ['2026-07-01', 0, 0],
    ])
    expect(report.uncovered.size).toBe(1)
  })

  it('10. shows the minimum for an unfinished retainer month, and nothing for future ones', () => {
    const data = input({
      entries: [entry('a', [6, 2, 9], 3)],
      contracts: [retainer()],
      to: '2026-06-10',
      today: '2026-06-10',
    })
    expect(billPeriod(data).revenue).toBe(1000)
    expect(billPeriod(data).months[0]).toMatchObject({ hoursUsed: 3, amount: 1000 })
    expect(billPeriod({ ...data, to: '2026-08-31' }).revenue).toBe(1000)
  })

  it('rounds each entry to 15 minutes when the contract says so', () => {
    const { lines } = draftInvoice(
      input({
        entries: [entry('a', [6, 2, 9], 0.5 + 5 / 60)],
        contracts: [makeContract({ bill_in_15_min_increments: true })],
      }),
    )
    expect(lines[0]).toMatchObject({ hours: 0.75, amount: 75 })
  })
})
