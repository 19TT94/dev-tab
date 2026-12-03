import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Pages
import ReportsPage from '../Reports'

// Utils
import { mockStore } from '../../lib/mockStore'
import * as utils from '../../lib/utils'
import { renderWithProviders } from '../../test/render'

describe('ReportsPage', () => {
  it('renders reports filters and summary', async () => {
    renderWithProviders(<ReportsPage />)

    expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument()
    expect(screen.getByLabelText('Client')).toBeInTheDocument()
    expect(screen.getByLabelText('Project')).toBeInTheDocument()

    await waitFor(() =>
      expect(screen.queryByText('Loading...')).not.toBeInTheDocument(),
    )

    expect(screen.getByRole('button', { name: 'Preview PDF' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument()
  })

  it('7. exports flat-fee hours as Included, with amounts only for overage', async () => {
    localStorage.clear()
    mockStore.deleteContract('seed-contract-1')
    mockStore.createContract({
      client_id: 'seed-client-1',
      start_month: '2020-01-01',
      is_retainer: true,
      monthly_hours: 6,
      rate: 0,
      flat_fee: 1000,
      overage_rate: 200,
      bill_in_15_min_increments: false,
    })
    mockStore.getTimeEntries({}).forEach((e) => mockStore.deleteTimeEntry(e.id))
    // Both at the start of today, so they fall in the default date range.
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    for (const [description, hours, minute] of [['flat-a', 5, 1], ['flat-b', 3, 2]] as const) {
      start.setMinutes(minute)
      mockStore.createTimeEntry({
        project_id: 'seed-project-1',
        description,
        started_at: start.toISOString(),
        ended_at: new Date(start.getTime() + hours * 3_600_000).toISOString(),
        duration_seconds: hours * 3600,
      })
    }
    const download = vi.spyOn(utils, 'downloadCsv').mockImplementation(() => {})
    const user = userEvent.setup()
    renderWithProviders(<ReportsPage />)
    await user.selectOptions(screen.getByLabelText('Client'), await screen.findByRole('option', { name: mockStore.getClients().find((c) => c.id === 'seed-client-1')!.name }))
    await screen.findAllByText('Included')
    await user.click(screen.getByRole('button', { name: 'Export CSV' }))

    const rows = download.mock.calls[0][1]
    const amountOf = (description: string) => rows.find((row) => row[2] === description)!.slice(7)
    expect(amountOf('flat-a')).toEqual(['', 'Included'])
    expect(amountOf('flat-b')).toEqual(['200.00', '400.00'])
    download.mockRestore()
  })
})
