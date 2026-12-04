import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { InvoiceWizard } from '../InvoiceWizard'

// Utils
import { toDateInputValue } from '../../lib/dateUtils'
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

  it('invoices one whole month and records the contract', async () => {
    const user = userEvent.setup()
    mockCreate.mockResolvedValue({})
    renderWithProviders(<InvoiceWizard onClose={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText('Client'), 'client-1')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2024-06' } })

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

  it('offers a single month, starting on the current one', () => {
    renderWithProviders(<InvoiceWizard onClose={vi.fn()} />)

    expect(screen.getByLabelText('Month')).toHaveValue(toDateInputValue(new Date()).slice(0, 7))
    expect(screen.queryByLabelText('First month')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Last month')).not.toBeInTheDocument()
  })

  it('does not invoice a month after the current one', async () => {
    const user = userEvent.setup()
    renderWithProviders(<InvoiceWizard onClose={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText('Client'), 'client-1')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2999-01' } })

    expect(screen.getByRole('button', { name: 'Future months cannot be invoiced' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Choose a valid period' })).toBeDisabled()
  })

  it('drafts nothing when time entries fail to load', async () => {
    const user = userEvent.setup()
    useTimeEntriesMock.mockReturnValue({ data: undefined, isLoading: false, isError: true })
    renderWithProviders(<InvoiceWizard onClose={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText('Client'), 'client-1')

    expect(screen.getByRole('button', { name: 'Could not load time entries' })).toBeDisabled()
  })

  it('shows why the invoice could not be saved', async () => {
    const user = userEvent.setup()
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    mockCreate.mockRejectedValue({ message: 'lines failed' })
    renderWithProviders(<InvoiceWizard onClose={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText('Client'), 'client-1')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2024-06' } })
    await user.click(screen.getByRole('button', { name: /Load line items/i }))
    await user.click(await screen.findByRole('button', { name: /Create Invoice/i }))

    await waitFor(() => expect(alert).toHaveBeenCalledWith('lines failed'))
    alert.mockRestore()
  })
})
