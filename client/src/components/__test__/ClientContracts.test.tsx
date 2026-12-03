import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { ClientContracts } from '../ClientContracts'

// Utils
import { mockStore } from '../../lib/mockStore'
import { renderWithProviders } from '../../test/render'

describe('ClientContracts', () => {
  beforeEach(() => {
    localStorage.clear()
    // These cases start from a client with no contracts.
    mockStore.deleteContract('seed-contract-1')
  })

  it('adds a contract and lists it as ongoing', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add Contract' }))
    await user.type(screen.getByLabelText('Start month'), '2026-06')
    await user.type(screen.getByLabelText('Rate ($/hr)'), '100')
    await user.type(screen.getByLabelText('Retainer Hours (Monthly)'), '40')
    await user.type(screen.getByLabelText('Overage rate ($/hr)'), '120')
    await user.click(screen.getByLabelText('Retainer'))
    await user.click(screen.getByRole('button', { name: 'Save Contract' }))

    expect(await screen.findByText('Jun 2026 – ongoing')).toBeInTheDocument()
    expect(screen.getByText(/40 hr\/mo retainer/)).toBeInTheDocument()
  })

  it('no longer says contracts are unused by billing', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Add Contract' }))

    expect(screen.queryByText(/not used for billing/i)).not.toBeInTheDocument()
  })

  it('explains the retainer option from the help icon', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add Contract' }))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await user.hover(screen.getByRole('button', { name: 'About retainers' }))

    expect(screen.getByRole('tooltip')).toHaveTextContent(/billed every month, even if unused/i)
  })

  it('shows the validation message when saving is rejected', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add Contract' }))
    await user.type(screen.getByLabelText('Start month'), '2026-06')
    await user.type(screen.getByLabelText('Rate ($/hr)'), '100')
    await user.click(screen.getByLabelText('Retainer'))
    await user.click(screen.getByRole('button', { name: 'Save Contract' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/retainer needs retainer hours/i)
  })

  const seed = (start_month: string) =>
    mockStore.createContract({
      client_id: 'seed-client-1',
      start_month,
      is_retainer: false,
      monthly_hours: null,
      rate: 100,
      overage_rate: null,
      bill_in_15_min_increments: false,
    })

  it('offers delete only on the newest contract', async () => {
    seed('2026-06-01')
    seed('2026-09-01')
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)

    await screen.findByText('Sep 2026 – ongoing')

    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(2)
  })

  it('shows why a delete failed', async () => {
    seed('2026-06-01')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(mockStore, 'deleteContract').mockImplementation(() => {
      // Supabase query errors are plain objects
      throw { message: 'Network unavailable' }
    })
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable')
    vi.restoreAllMocks()
  })

  it('marks a month as not billed', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)

    fireEvent.change(screen.getByLabelText('Month not billed'), { target: { value: '2026-03' } })
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Mark not billed' }))

    expect(await screen.findByText('Mar 2026 · not billed')).toBeInTheDocument()
  })
})

describe('ClientContracts flat fee', () => {
  beforeEach(() => {
    localStorage.clear()
    mockStore.deleteContract('seed-contract-1')
  })

  const openForm = async () => {
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add Contract' }))
    await user.type(screen.getByLabelText('Start month'), '2026-06')
    await user.click(screen.getByLabelText('Flat monthly fee'))
    return user
  }

  it('6. saves a flat fee without asking for an hourly rate, and can edit it', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)
    const user = await openForm()

    expect(screen.queryByLabelText('Rate ($/hr)')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Monthly fee ($)'), '1000')
    await user.type(screen.getByLabelText('Retainer Hours (Monthly)'), '6')
    await user.type(screen.getByLabelText('Overage rate ($/hr)'), '200')
    await user.click(screen.getByRole('button', { name: 'Save Contract' }))

    expect(
      await screen.findByText('$1,000.00/mo flat · 6 hrs included · $200.00/hr over'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Flat monthly fee')).toBeChecked()
    expect(screen.getByLabelText('Monthly fee ($)')).toHaveValue(1000)
  })

  it('6. rejects a flat fee with no amount', async () => {
    renderWithProviders(<ClientContracts clientId="seed-client-1" />)
    const user = await openForm()

    await user.click(screen.getByRole('button', { name: 'Save Contract' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a monthly fee.')
  })
})
