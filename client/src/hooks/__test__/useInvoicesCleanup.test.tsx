import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Hooks
import { useInvoiceMutations } from '../useInvoices'

// Utils
import { createTestQueryClient } from '../../test/render'

const db = vi.hoisted(() => ({
  failing: '',
  deleted: [] as string[],
}))

vi.mock('../../lib/config', () => ({ isMockMode: false }))
vi.mock('../../lib/utils', () => ({ generateInvoiceNumber: async () => 'INV-1' }))
vi.mock('../useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }))
vi.mock('../../lib/supabase', () => {
  const result = (step: string) => ({
    error: db.failing === step ? { message: `${step} failed` } : null,
  })
  return {
    supabase: {
      from: (table: string) => ({
        insert: () =>
          table === 'invoices'
            ? { select: () => ({ single: async () => ({ data: { id: 'invoice-1' }, error: null }) }) }
            : Promise.resolve(result('lines')),
        update: () => ({ in: async () => result('entries') }),
        delete: () => ({
          eq: async (_column: string, id: string) => {
            db.deleted.push(`${table}:${id}`)
            return { error: null }
          },
        }),
      }),
    },
  }
})

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>
}

const input = {
  client_id: 'client-1',
  period_start: '2024-06-01',
  period_end: '2024-06-30',
  line_items: [
    {
      project_id: 'project-1',
      project_name: 'Project',
      description: 'Work',
      hours: 1,
      actual_hours: 1,
      rate: 100,
      amount: 100,
      time_entry_ids: ['entry-1'],
      tier: 'standard' as const,
    },
  ],
}

describe('creating an invoice', () => {
  beforeEach(() => {
    db.failing = ''
    db.deleted = []
  })

  it.each(['lines', 'entries'])('deletes the invoice when saving %s fails', async (step) => {
    db.failing = step
    const { result } = renderHook(() => useInvoiceMutations(), { wrapper })

    await expect(result.current.create.mutateAsync(input)).rejects.toMatchObject({
      message: `${step} failed`,
    })
    expect(db.deleted).toEqual(['invoices:invoice-1'])
  })

  it('keeps the invoice when every step succeeds', async () => {
    const { result } = renderHook(() => useInvoiceMutations(), { wrapper })

    await result.current.create.mutateAsync(input)

    expect(db.deleted).toEqual([])
  })
})
