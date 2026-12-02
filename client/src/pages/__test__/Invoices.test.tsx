import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Pages
import InvoicesPage from '../Invoices'

// Utils
import { mockStore } from '../../lib/mockStore'
import { renderWithProviders } from '../../test/render'

const createDraftInvoice = () => {
  const client = mockStore.getClients()[0]
  const project = mockStore.getProjects(true).find((p) => p.client_id === client.id)!
  return mockStore.createInvoice({
    client_id: client.id,
    period_start: '2024-07-01',
    period_end: '2024-07-31',
    line_items: [
      {
        project_id: project.id,
        project_name: project.name,
        description: project.name,
        hours: 1,
        actual_hours: 1,
        rate: 100,
        amount: 100,
        time_entry_ids: [],
        tier: 'standard',
      },
    ],
  })
}

const openInvoice = async (invoiceNumber: string) => {
  renderWithProviders(<InvoicesPage />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: new RegExp(invoiceNumber) }))
  return user
}

describe('InvoicesPage', () => {
  it('renders invoices page', async () => {
    renderWithProviders(<InvoicesPage />)

    expect(screen.getByRole('heading', { name: 'Invoices' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New Invoice' })).toBeInTheDocument()

    await waitFor(() =>
      expect(screen.queryByText('Loading...')).not.toBeInTheDocument(),
    )
  })

  it('updates the detail view immediately after marking as sent', async () => {
    const invoice = createDraftInvoice()
    const user = await openInvoice(invoice.invoice_number)

    await user.click(await screen.findByRole('button', { name: 'Mark as Sent' }))

    expect(await screen.findByRole('button', { name: 'Mark as Paid' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revert to Draft' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark as Sent' })).not.toBeInTheDocument()
    expect(screen.getByText('sent')).toBeInTheDocument()
  })

  it('shows a success message after each status change', async () => {
    const invoice = createDraftInvoice()
    const user = await openInvoice(invoice.invoice_number)

    await user.click(await screen.findByRole('button', { name: 'Mark as Sent' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Invoice marked as sent')

    await user.click(screen.getByRole('button', { name: 'Mark as Paid' }))
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Invoice marked as paid'),
    )
  })
})
