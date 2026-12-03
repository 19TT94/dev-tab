import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Components
import { ProjectForm } from '../ProjectForm'

// Utils
import { renderWithProviders } from '../../test/render'

describe('ProjectForm', () => {
  it('asks for and saves only the project name', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(<ProjectForm clientId="client-1" onSave={onSave} />)
    const user = userEvent.setup()

    expect(screen.queryByLabelText(/rate/i)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Project name'), 'Site')
    await user.click(screen.getByRole('button', { name: 'Save Project' }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toEqual({ client_id: 'client-1', name: 'Site' })
  })
})
