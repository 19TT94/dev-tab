import { useForm, useWatch } from 'react-hook-form'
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
  is_flat: boolean
  flat_fee: string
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
  const { register, handleSubmit, control, formState: { isSubmitting } } = useForm<ContractFormData>({
    defaultValues: {
      start_month: contract?.start_month.slice(0, 7) ?? '',
      rate: contract && contract.flat_fee == null ? String(contract.rate) : '',
      is_flat: contract?.flat_fee != null,
      flat_fee: contract?.flat_fee?.toString() ?? '',
      monthly_hours: contract?.monthly_hours?.toString() ?? '',
      overage_rate: contract?.overage_rate?.toString() ?? '',
      is_retainer: contract?.is_retainer ?? false,
      bill_in_15_min_increments: contract?.bill_in_15_min_increments ?? false,
    },
  })

  const isFlat = useWatch({ control, name: 'is_flat' })

  const submit = (data: ContractFormData) =>
    onSave({
      client_id: clientId,
      start_month: data.start_month ? `${data.start_month}-01` : '',
      // A flat fee covers the retainer hours, so there is no hourly rate below the limit.
      rate: data.is_flat ? 0 : data.rate === '' ? Number.NaN : Number(data.rate),
      flat_fee: data.is_flat ? (data.flat_fee === '' ? Number.NaN : Number(data.flat_fee)) : null,
      monthly_hours: optionalNumber(data.monthly_hours),
      overage_rate: optionalNumber(data.overage_rate),
      is_retainer: data.is_flat || data.is_retainer,
      bill_in_15_min_increments: data.bill_in_15_min_increments,
    })

  return (
    <FormStack onSubmit={handleSubmit(submit)} noValidate>
      <Input label="Start month" type="month" placeholder="YYYY-MM" {...register('start_month')} />
      <CheckboxLabel>
        <Checkbox {...register('is_flat')} />
        Flat monthly fee
      </CheckboxLabel>
      {isFlat ? (
        <Input key="flat_fee" label="Monthly fee ($)" type="number" step="0.01" min="0" {...register('flat_fee')} />
      ) : (
        <Input key="rate" label="Rate ($/hr)" type="number" step="0.01" min="0" {...register('rate')} />
      )}
      <Input label="Overage rate ($/hr)" type="number" step="0.01" min="0" {...register('overage_rate')} />
      <Input label="Retainer Hours (Monthly)" type="number" step="0.25" min="0" {...register('monthly_hours')} />
      {!isFlat && (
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
      )}
      <CheckboxLabel>
        <Checkbox {...register('bill_in_15_min_increments')} />
        Bill in 15-minute increments
      </CheckboxLabel>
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
