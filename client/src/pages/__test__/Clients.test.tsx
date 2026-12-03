import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Pages
import ClientsPage from '../Clients'

// Utils
import { mockStore } from '../../lib/mockStore'
import { renderWithProviders } from '../../test/render'

describe('ClientsPage', () => {
  it('renders clients page with seed data', async () => {
    renderWithProviders(<ClientsPage />)

    expect(screen.getByRole('heading', { name: 'Clients & Projects' })).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Company 1')).toBeInTheDocument()
      expect(screen.getByText('Company 2')).toBeInTheDocument()
    })
  })

  it('summarizes each client by its current contract, with no project rates', async () => {
    localStorage.clear()
    mockStore.deleteContract('seed-contract-2')
    renderWithProviders(<ClientsPage />)

    expect(await screen.findByText(/\$150\.00\/hr · 15 hr\/mo/)).toBeInTheDocument()
    expect(screen.getByText(/No current contract/)).toBeInTheDocument()

    await userEvent.setup().click(screen.getByText('Company 1'))
    expect(await screen.findByText('Internal Tools')).toBeInTheDocument()
    expect(screen.queryByText('$100.00 /hr')).not.toBeInTheDocument()
    expect(screen.queryByText(/\$100\.00/)).not.toBeInTheDocument()
  })
})
