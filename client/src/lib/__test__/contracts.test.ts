import { beforeEach, describe, expect, it } from 'vitest'

// Utils
import { mockStore } from '../mockStore'
import { validateContract } from '../contracts'

// Types
import type { ContractInput, ContractWithUsage } from '../../types/database'

const input = (overrides: Partial<ContractInput> = {}): ContractInput => ({
  client_id: 'seed-client-1',
  start_month: '2026-06-01',
  is_retainer: false,
  monthly_hours: 40,
  rate: 100,
  overage_rate: 120,
  bill_in_15_min_increments: false,
  ...overrides,
})

const list = () => mockStore.getContracts('seed-client-1')

describe('adding contracts', () => {
  beforeEach(() => {
    localStorage.clear()
    // These cases start from a client with no contracts.
    mockStore.deleteContract('seed-contract-1')
  })

  it('ends the running contract the month before the new one starts', () => {
    mockStore.createContract(input())
    mockStore.createContract(input({ start_month: '2026-09-01' }))

    expect(list().map((c) => [c.start_month, c.end_month])).toEqual([
      ['2026-09-01', null],
      ['2026-06-01', '2026-08-01'],
    ])
  })

  it('requires a start after the latest contract', () => {
    mockStore.createContract(input())

    expect(() => mockStore.createContract(input())).toThrow(/start after/i)
    expect(() => mockStore.createContract(input({ start_month: '2026-01-01' }))).toThrow(/start after/i)
    expect(list()).toHaveLength(1)
  })
})

describe('validateContract', () => {
  it.each([
    [{ is_retainer: true, monthly_hours: null, overage_rate: null }, /retainer needs retainer hours/i],
    [{ overage_rate: null }, /overage rate/i],
    [{ rate: -1 }, /negative/i],
    [{ overage_rate: -1 }, /negative/i],
    [{ monthly_hours: 0 }, /more than 0/i],
  ])('rejects %o', (overrides, message) => {
    expect(validateContract(input(overrides), [])).toMatch(message)
  })

  it('accepts a plain hourly contract', () => {
    expect(validateContract(input({ monthly_hours: null, overage_rate: null }), [])).toBeNull()
  })

  it('rejects months that overlap an ended contract', () => {
    const ended: ContractWithUsage = {
      ...input(),
      id: 'a',
      user_id: 'u',
      created_at: '',
      end_month: '2026-12-01',
      last_priced_month: null,
    }

    expect(validateContract(input({ start_month: '2026-09-01' }), [ended])).toMatch(/overlap/i)
  })
})

describe('locking', () => {
  beforeEach(() => {
    localStorage.clear()
    // These cases start from a client with no contracts.
    mockStore.deleteContract('seed-contract-1')
  })

  const priceInvoice = (contractId: string, periodEnd: string) => {
    const project = mockStore.getProjects(true).find((p) => p.client_id === 'seed-client-1')!
    mockStore.createInvoice({
      client_id: 'seed-client-1',
      period_start: `${periodEnd.slice(0, 7)}-01`,
      period_end: periodEnd,
      line_items: [
        {
          project_id: project.id,
          project_name: project.name,
          description: 'Work',
          hours: 1,
          actual_hours: 1,
          rate: 100,
          amount: 100,
          time_entry_ids: [],
          tier: 'standard',
          contract_id: contractId,
        },
      ],
    })
  }

  it('locks a contract an invoice was priced from', () => {
    const contract = mockStore.createContract(input())
    priceInvoice(contract.id, '2026-07-31')

    expect(list()[0].last_priced_month).toBe('2026-07-01')
    expect(() => mockStore.updateContract(contract.id, input({ rate: 200 }))).toThrow(/locked/i)
    expect(() => mockStore.deleteContract(contract.id)).toThrow(/locked/i)
    expect(() => mockStore.createContract(input({ start_month: '2026-07-01' }))).toThrow(/after/i)
    expect(() => mockStore.createContract(input({ start_month: '2026-08-01' }))).not.toThrow()
  })

  it('ignores invoices that were not priced from a contract', () => {
    const project = mockStore.getProjects(true).find((p) => p.client_id === 'seed-client-1')!
    mockStore.createInvoice({
      client_id: 'seed-client-1',
      period_start: '2026-07-01',
      period_end: '2026-07-31',
      line_items: [
        { project_id: project.id, project_name: project.name, description: 'Old', hours: 1, actual_hours: 1, rate: 1, amount: 1, time_entry_ids: [], tier: 'standard' },
      ],
    })
    const contract = mockStore.createContract(input())

    expect(() => mockStore.updateContract(contract.id, input({ rate: 200 }))).not.toThrow()
    expect(list()[0].rate).toBe(200)
  })

  it('reopens the previous contract when the newest is deleted', () => {
    mockStore.createContract(input())
    const newer = mockStore.createContract(input({ start_month: '2026-09-01' }))
    mockStore.deleteContract(newer.id)

    expect(list().map((c) => c.end_month)).toEqual([null])
  })

  it('moves the previous end month when a start month is corrected', () => {
    mockStore.createContract(input())
    const newer = mockStore.createContract(input({ start_month: '2026-09-01' }))
    mockStore.updateContract(newer.id, input({ start_month: '2026-10-01' }))

    expect(list().map((c) => c.end_month)).toEqual([null, '2026-09-01'])
  })
})

describe('review fixes', () => {
  beforeEach(() => {
    localStorage.clear()
    // These cases start from a client with no contracts.
    mockStore.deleteContract('seed-contract-1')
  })

  it.each(['June 2026-01', '2026-13-01', '2026-6-01'])('rejects start month %s', (start_month) => {
    expect(validateContract(input({ start_month }), [])).toMatch(/YYYY-MM/)
  })

  it('only deletes the newest contract', () => {
    const older = mockStore.createContract(input())
    mockStore.createContract(input({ start_month: '2026-09-01' }))

    expect(() => mockStore.deleteContract(older.id)).toThrow(/newest/i)
    expect(list()).toHaveLength(2)
  })

  it('removes contracts with their client', () => {
    mockStore.createContract(input())
    mockStore.deleteClient('seed-client-1')

    expect(list()).toEqual([])
  })
})
