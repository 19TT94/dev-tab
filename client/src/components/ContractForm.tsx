import { useForm } from 'react-hook-form'
import styled from 'styled-components'

// Components
import { Button } from './Button'
import { Input } from './FormFields'
import { ButtonRow, Checkbox, CheckboxLabel, FormStack, Help, Text } from './ui'

// Types
import type { ClientContract, ContractInput } from '../types/database'

interface ContractFormData {
  start_month: string
  rate: string
  monthly_hours: string
  overage_rate: string
  is_retainer: boolean
  bill_in_15_min_increments: boolean
}

interface ContractFormProps {
  clientId: string
  contract?: ClientContract
  error: string | null
  onSave: (input: ContractInput) => Promise<void>
  onCancel: () => void
}

const optionalNumber = (value: string) => (value === '' ? null : Number(value))

export const ContractForm = ({ clientId, contract, error, onSave, onCancel }: ContractFormProps) => {
  const { register, handleSubmit, formState: { isSubmitting } } = useForm<ContractFormData>({
    defaultValues: {
      start_month: contract?.start_month.slice(0, 7) ?? '',
      rate: contract ? String(contract.rate) : '',
      monthly_hours: contract?.monthly_hours?.toString() ?? '',
      overage_rate: contract?.overage_rate?.toString() ?? '',
      is_retainer: contract?.is_retainer ?? false,
      bill_in_15_min_increments: contract?.bill_in_15_min_increments ?? false,
    },
  })

  const submit = (data: ContractFormData) =>
    onSave({
      client_id: clientId,
      start_month: data.start_month ? `${data.start_month}-01` : '',
      rate: data.rate === '' ? Number.NaN : Number(data.rate),
      monthly_hours: optionalNumber(data.monthly_hours),
      overage_rate: optionalNumber(data.overage_rate),
      is_retainer: data.is_retainer,
      bill_in_15_min_increments: data.bill_in_15_min_increments,
    })

  return (
    <FormStack onSubmit={handleSubmit(submit)} noValidate>
      <Input label="Start month" type="month" placeholder="YYYY-MM" {...register('start_month')} />
      <Input label="Rate ($/hr)" type="number" step="0.01" min="0" {...register('rate')} />
      <Input label="Overage rate ($/hr)" type="number" step="0.01" min="0" {...register('overage_rate')} />
      <Input label="Retainer Hours (Monthly)" type="number" step="0.25" min="0" {...register('monthly_hours')} />
      <RetainerRow>
        <CheckboxLabel>
          <Checkbox {...register('is_retainer')} />
          Retainer
        </CheckboxLabel>
        <Help label="About retainers">
          Checked: the monthly retainer hours are billed every month, even if unused.
          Unchecked: only hours worked are billed. Either way, hours above the monthly
          number bill at the overage rate.
        </Help>
      </RetainerRow>
      <CheckboxLabel>
        <Checkbox {...register('bill_in_15_min_increments')} />
        Bill in 15-minute increments
      </CheckboxLabel>
      <Text $size="xs" $color="muted">
        Contracts are not used for billing yet.
      </Text>
      {error && (
        <Text role="alert" $size="xs">
          {error}
        </Text>
      )}
      <ButtonRow>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : 'Save Contract'}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </ButtonRow>
    </FormStack>
  )
}

// Style Overrides
const RetainerRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`
