import { useForm } from 'react-hook-form'

// Components
import { Button } from './Button'
import { Input } from './FormFields'
import { ButtonRow, FormStack } from './ui'

// Types
import type { ProjectWithClient } from '../types/database'

export interface ProjectFormPayload {
  client_id: string
  name: string
}

interface ProjectFormProps {
  clientId: string
  project?: ProjectWithClient
  onSave: (data: ProjectFormPayload) => Promise<void>
  onCancel?: () => void
}

export const ProjectForm = ({ clientId, project, onSave, onCancel }: ProjectFormProps) => {
  const { register, handleSubmit, formState: { isSubmitting } } = useForm<{ name: string }>({
    defaultValues: { name: project?.name ?? '' },
  })

  const submit = handleSubmit(async (data) => {
    await onSave({ client_id: clientId, name: data.name })
  })

  return (
    <FormStack onSubmit={submit}>
      <Input label="Project name" {...register('name', { required: true })} />
      <ButtonRow>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : 'Save Project'}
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
