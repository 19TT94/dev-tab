import { useForm } from 'react-hook-form'

// Components
import { Button } from './Button'
import { Input } from './FormFields'
import { ButtonRow, FormStack } from './ui'

// Types
import type { Client } from '../types/database'

export interface ClientFormData {
  name: string
  email: string
  address: string
}

interface ClientFormProps {
  client?: Client
  onSave: (data: ClientFormData) => Promise<void>
  onCancel?: () => void
}

export const ClientForm = ({ client, onSave, onCancel }: ClientFormProps) => {
  const { register, handleSubmit, formState: { isSubmitting } } = useForm<ClientFormData>({
    defaultValues: {
      name: client?.name ?? '',
      email: client?.email ?? '',
      address: client?.address ?? '',
    },
  })

  return (
    <FormStack onSubmit={handleSubmit((data) => onSave(data))}>
      <Input label="Name" {...register('name', { required: true })} />
      <Input label="Email" type="email" {...register('email')} />
      <Input label="Billing address" {...register('address')} />
      <ButtonRow>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : client ? 'Update Client' : 'Add Client'}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </ButtonRow>
    </FormStack>
  )
}
