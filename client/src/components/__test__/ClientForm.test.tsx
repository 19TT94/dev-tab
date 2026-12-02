import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { ClientForm } from '../ClientForm'

// Utils
import { renderWithProviders } from '../../test/render'
import { makeClient } from '../../test/fixtures'

describe('ClientForm', () => {
  it('saves the 15-minute increment setting when ticked', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(<ClientForm onSave={onSave} />)
    const user = userEvent.setup()

    await user.type(screen.getByLabelText('Name'), 'Acme')
    await user.click(screen.getByLabelText('Bill in 15-minute increments'))
    await user.click(screen.getByRole('button', { name: 'Add Client' }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({ bill_in_15_min_increments: true })
  })

  it('shows the saved setting when editing a client', () => {
    renderWithProviders(
      <ClientForm
        client={makeClient({ bill_in_15_min_increments: true })}
        onSave={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('Bill in 15-minute increments')).toBeChecked()
  })
})
