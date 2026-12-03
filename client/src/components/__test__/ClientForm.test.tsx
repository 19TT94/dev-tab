import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { ClientForm } from '../ClientForm'

// Utils
import { renderWithProviders } from '../../test/render'
import { makeClient } from '../../test/fixtures'

describe('ClientForm', () => {
  it('asks for and saves only name, email and billing address', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(<ClientForm client={makeClient({ name: 'Acme' })} onSave={onSave} />)

    expect(screen.queryByLabelText(/rate|retainer|15-minute/i)).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Update Client' }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toEqual({ name: 'Acme', email: '', address: '' })
  })
})
