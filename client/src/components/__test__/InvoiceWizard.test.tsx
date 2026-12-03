import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { InvoiceWizard } from '../InvoiceWizard'

// Utils
import { renderWithProviders } from '../../test/render'
import { makeClient, makeTimeEntry } from '../../test/fixtures'

const mockCreate = vi.fn()
const useTimeEntriesMock = vi.fn()

vi.mock('../../hooks/useClients', () => ({
  useClients: () => ({
    data: [makeClient({ id: 'client-1', name: 'Acme Corp' })],
  }),
}))

vi.mock('../../hooks/useBillingData', () => {
  const data = {
    contracts: [
      {
        id: 'contract-1',
        client_id: 'client-1',
        start_month: '2024-01-01',
        end_month: null,
        is_retainer: false,
        monthly_hours: null,
        rate: 100,
        overage_rate: null,
        bill_in_15_min_increments: false,
      },
    ],
    unbilledMonths: [],
    invoices: [],
  }
  return { useBillingData: () => ({ data, isReady: true, isError: false }) }
})

vi.mock('../../hooks/useInvoices', () => ({
  useInvoiceMutations: () => ({
    create: { mutateAsync: mockCreate, isPending: false },
  }),
}))

vi.mock('../../hooks/useTimeEntries', () => ({
  useTimeEntries: (filters: unknown) => useTimeEntriesMock(filters),
}))

describe('InvoiceWizard', () => {
  beforeEach(() => {
    mockCreate.mockReset()
    useTimeEntriesMock.mockReset()
    useTimeEntriesMock.mockReturnValue({
      data: [
        makeTimeEntry({
          id: 'entry-1',
          description: 'Ticket work',
          started_at: '2024-06-15T12:00:00.000Z',
          ended_at: '2024-06-15T13:00:00.000Z',
        }),
      ],
      isLoading: false,
    })
  })

  it('invoices whole months and records the contract', async () => {
    const user = userEvent.setup()
    mockCreate.mockResolvedValue({})
    renderWithProviders(<InvoiceWizard onClose={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText('Client'), 'client-1')
    fireEvent.change(screen.getByLabelText('First month'), { target: { value: '2024-06' } })
    fireEvent.change(screen.getByLabelText('Last month'), { target: { value: '2024-06' } })

    await user.click(screen.getByRole('button', { name: /Load line items/i }))
    await user.click(await screen.findByRole('button', { name: /Create Invoice/i }))

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          period_start: '2024-06-01',
          period_end: '2024-06-30',
          line_items: [expect.objectContaining({ contract_id: 'contract-1', amount: 100 })],
        }),
      )
    })
  })
})
