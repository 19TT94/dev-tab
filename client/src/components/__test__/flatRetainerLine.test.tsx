import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { InvoiceDocument } from '../InvoiceDocument'
import { InvoiceWizard } from '../InvoiceWizard'
import InvoicesPage from '../../pages/Invoices'

// Utils
import { mockStore } from '../../lib/mockStore'
import { renderWithProviders } from '../../test/render'

// Plain elements without the PDF style arrays, which the DOM cannot take.
vi.mock('@react-pdf/renderer', () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Document: Box,
    Page: Box,
    Text: Box,
    View: Box,
    Image: () => null,
    Link: Box,
    Font: { register: () => {} },
    StyleSheet: { create: (styles: unknown) => styles },
    PDFViewer: Box,
    pdf: () => ({ toBlob: async () => new Blob() }),
  }
})

const seedFlatContract = () => {
  localStorage.clear()
  mockStore.deleteContract('seed-contract-1')
  return mockStore.createContract({
    client_id: 'seed-client-1',
    start_month: '2020-01-01',
    is_retainer: true,
    monthly_hours: 6,
    rate: 0,
    flat_fee: 1000,
    overage_rate: 200,
    bill_in_15_min_increments: false,
  })
}

const line = (contractId: string, projectId: string | null, description: string) => ({
  project_id: projectId,
  project_name: '',
  description,
  hours: projectId ? 2 : 1,
  actual_hours: projectId ? 2 : 0,
  rate: projectId ? 200 : 1000,
  amount: projectId ? 400 : 1000,
  time_entry_ids: [],
  tier: projectId ? ('overage' as const) : ('retainer' as const),
  contract_id: contractId,
})

/** A saved invoice with a reworded flat retainer line and an overage line. */
const saveInvoice = () => {
  const contract = seedFlatContract()
  return mockStore.createInvoice({
    client_id: 'seed-client-1',
    period_start: '2026-06-01',
    period_end: '2026-06-30',
    line_items: [
      line(contract.id, null, 'Reserved time'),
      line(contract.id, 'seed-project-1', 'Overage'),
    ],
  })
}

describe('flat retainer line display', () => {
  beforeEach(() => localStorage.clear())

  it('1. shows a dash for hours and rate on the PDF', () => {
    const invoice = saveInvoice()
    const { container } = render(<InvoiceDocument invoice={mockStore.getInvoice(invoice.id)} />)
    const text = container.textContent!

    expect(text).toContain('Reserved time——$1,000.00')
    expect(text).toContain('Overage2:00$200$400.00')
  })

  it('1. shows a dash for hours and rate in the app', async () => {
    const invoice = saveInvoice()
    renderWithProviders(<InvoicesPage />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: new RegExp(invoice.invoice_number) }))

    const retainer = (await screen.findByText('Reserved time')).closest('tr')!
    expect(within(retainer).getAllByText('—')).toHaveLength(2)
    expect(within(retainer).getByText('$1,000.00')).toBeInTheDocument()
    const overage = screen.getByRole('row', { name: /Overage/ })
    expect(within(overage).getByText('2.00')).toBeInTheDocument()
    expect(within(overage).getByText('$200.00')).toBeInTheDocument()
  })

  it('2. shows dashes instead of hour and rate fields on a new invoice', async () => {
    seedFlatContract()
    renderWithProviders(<InvoiceWizard onClose={() => {}} />)
    const user = userEvent.setup()
    await user.selectOptions(
      screen.getByLabelText('Client'),
      await screen.findByRole('option', { name: mockStore.getClients().find((c) => c.id === 'seed-client-1')!.name }),
    )
    await user.click(await screen.findByRole('button', { name: 'Load line items' }))

    const description = screen.getByDisplayValue(/^Retainer — /)
    const row = description.closest('tr')!
    expect(within(row).getAllByText('—')).toHaveLength(2)
    expect(within(row).queryByRole('spinbutton')).not.toBeInTheDocument()
    await user.type(description, '!')
    expect((description as HTMLInputElement).value).toMatch(/!$/)
  })
})
