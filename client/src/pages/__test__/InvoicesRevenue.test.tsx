import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Pages
import InvoicesPage from '../Invoices'

// Utils
import { mockStore } from '../../lib/mockStore'
import { renderWithProviders } from '../../test/render'

// Types
import type { InvoiceStatus } from '../../types/database'

const addInvoice = (status: InvoiceStatus, amount: number, start: string, end: string) => {
  const client = mockStore.getClients()[0]
  const project = mockStore.getProjects(true).find((p) => p.client_id === client.id)!
  const invoice = mockStore.createInvoice({
    client_id: client.id,
    period_start: start,
    period_end: end,
    line_items: [
      {
        project_id: project.id,
        project_name: project.name,
        description: project.name,
        hours: 1,
        actual_hours: 1,
        rate: amount,
        amount,
        time_entry_ids: [],
        tier: 'standard',
      },
    ],
  })
  mockStore.updateInvoiceStatus({ id: invoice.id, status })
}

const card = () => screen.getByRole('group', { name: 'Paid revenue' })

describe('InvoicesPage paid revenue', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 15, 12))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens on the current quarter and totals only the paid invoices billed in it', async () => {
    addInvoice('paid', 100, '2026-10-01', '2026-10-31')
    addInvoice('paid', 200, '2026-12-01', '2026-12-31')
    addInvoice('sent', 400, '2026-11-01', '2026-11-30')
    addInvoice('draft', 800, '2026-12-01', '2026-12-31')
    addInvoice('paid', 1600, '2026-09-01', '2026-09-30')

    renderWithProviders(<InvoicesPage />)

    expect(await screen.findByText('Q4 2026')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$300.00')
    expect(card()).toHaveTextContent('Oct – Dec')
  })

  it('totals the month and year views over their own periods', async () => {
    addInvoice('paid', 100, '2026-02-01', '2026-02-28')
    addInvoice('paid', 200, '2026-11-01', '2026-11-30')
    addInvoice('paid', 400, '2026-12-01', '2026-12-31')
    const user = userEvent.setup()

    renderWithProviders(<InvoicesPage />)
    await user.click(await screen.findByRole('button', { name: 'Month' }))

    expect(screen.getByText('November 2026')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$200.00')

    await user.click(screen.getByRole('button', { name: 'Year' }))

    expect(screen.getByText('2026')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$700.00')
  })

  it('steps back and forward across a year boundary with the arrows', async () => {
    addInvoice('paid', 100, '2026-12-01', '2026-12-31')
    addInvoice('paid', 200, '2027-01-01', '2027-01-31')
    const user = userEvent.setup()

    renderWithProviders(<InvoicesPage />)
    await user.click(await screen.findByRole('button', { name: 'Next period' }))

    expect(screen.getByText('Q1 2027')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$200.00')

    await user.click(screen.getByRole('button', { name: 'Previous period' }))

    expect(screen.getByText('Q4 2026')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$100.00')
  })

  it('returns to the current period on a view switch and steps by that view', async () => {
    addInvoice('paid', 100, '2026-10-01', '2026-10-31')
    addInvoice('paid', 200, '2025-12-01', '2025-12-31')
    const user = userEvent.setup()

    renderWithProviders(<InvoicesPage />)
    await user.click(await screen.findByRole('button', { name: 'Previous period' }))
    await user.click(screen.getByRole('button', { name: 'Month' }))
    expect(screen.getByText('November 2026')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Previous period' }))
    expect(screen.getByText('October 2026')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$100.00')

    await user.click(screen.getByRole('button', { name: 'Year' }))
    await user.click(screen.getByRole('button', { name: 'Previous period' }))
    expect(screen.getByText('2025')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$200.00')
  })

  it('counts an invoice spanning several months in its last month', async () => {
    addInvoice('paid', 100, '2026-08-01', '2026-10-31')
    const user = userEvent.setup()

    renderWithProviders(<InvoicesPage />)
    await screen.findByText('Q4 2026')

    expect(card()).toHaveTextContent('$100.00')

    await user.click(screen.getByRole('button', { name: 'Previous period' }))

    expect(card()).toHaveTextContent('$0.00')
  })

  it('keeps the period and counts an invoice once it is marked paid', async () => {
    addInvoice('sent', 100, '2026-08-01', '2026-08-31')
    const user = userEvent.setup()

    renderWithProviders(<InvoicesPage />)
    await user.click(await screen.findByRole('button', { name: 'Previous period' }))
    expect(card()).toHaveTextContent('$0.00')

    await user.click(screen.getByRole('button', { name: /INV-/ }))
    await user.click(await screen.findByRole('button', { name: 'Mark as Paid' }))
    await screen.findByRole('status')
    await user.click(screen.getByRole('button', { name: /Back to invoices/ }))

    expect(screen.getByText('Q3 2026')).toBeInTheDocument()
    expect(card()).toHaveTextContent('$100.00')
  })

  it('shows an error instead of a zero figure when invoices fail to load', async () => {
    vi.spyOn(mockStore, 'getInvoices').mockImplementation(() => {
      throw new Error('offline')
    })

    renderWithProviders(<InvoicesPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent('revenue is not shown')
    expect(screen.queryByRole('group', { name: 'Paid revenue' })).not.toBeInTheDocument()
    expect(screen.queryByText('No invoices yet.')).not.toBeInTheDocument()
  })

  it('keeps the figure without an error when a later refresh fails', async () => {
    addInvoice('paid', 100, '2026-11-01', '2026-11-30')
    const { queryClient } = renderWithProviders(<InvoicesPage />)
    await screen.findByText('Q4 2026')

    vi.spyOn(mockStore, 'getInvoices').mockImplementation(() => {
      throw new Error('offline')
    })
    await act(() => queryClient.refetchQueries({ queryKey: ['invoices'] }))
    await waitFor(() =>
      expect(queryClient.getQueryCache().findAll({ queryKey: ['invoices'] })[0].state.status).toBe(
        'error',
      ),
    )

    expect(card()).toHaveTextContent('$100.00')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
