import { useState } from 'react'
import styled from 'styled-components'

// Hooks
import { useContracts, useContractMutations } from '../hooks/useContracts'

// Components
import { Button } from './Button'
import { ContractForm } from './ContractForm'
import { UnbilledMonths } from './UnbilledMonths'
import { ButtonRow, Modal, Text } from './ui'

// Utils
import {
  errorMessage,
  formatContractMonth,
  isContractLocked,
  isNewestContract,
} from '../lib/contracts'
import { formatCurrency } from '../lib/utils'

// Types
import type { ContractInput, ContractWithUsage } from '../types/database'

const describeTerms = (contract: ContractWithUsage) => {
  const parts = [`${formatCurrency(contract.rate)}/hr`]
  if (contract.monthly_hours != null) {
    parts.push(
      `${contract.monthly_hours} hr/mo${contract.is_retainer ? ' retainer' : ''}`,
      `${formatCurrency(contract.overage_rate!)}/hr over`,
    )
  }
  if (contract.bill_in_15_min_increments) parts.push('15-min increments')
  return parts.join(' · ')
}

export const ClientContracts = ({ clientId }: { clientId: string }) => {
  const { data: contracts = [], isError } = useContracts(clientId)
  const { create, update, remove } = useContractMutations()
  // undefined: closed, null: adding, otherwise the contract being edited
  const [editing, setEditing] = useState<ContractWithUsage | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const open = (contract: ContractWithUsage | null) => {
    setError(null)
    setEditing(contract)
  }
  const close = () => setEditing(undefined)

  const save = async (input: ContractInput) => {
    try {
      if (editing) await update.mutateAsync({ id: editing.id, input })
      else await create.mutateAsync(input)
      close()
    } catch (cause) {
      setError(errorMessage(cause, 'Could not save the contract.'))
    }
  }

  const deleteContract = async (contract: ContractWithUsage) => {
    if (!confirm('Delete this contract?')) return
    setDeleteError(null)
    try {
      await remove.mutateAsync(contract)
    } catch (cause) {
      setDeleteError(errorMessage(cause, 'Could not delete the contract.'))
    }
  }

  return (
    <Section>
      <Header>
        <Title>Contracts</Title>
        <Button size="sm" variant="secondary" onClick={() => open(null)}>
          Add Contract
        </Button>
      </Header>

      {deleteError && (
        <Text role="alert" $size="xs">
          {deleteError}
        </Text>
      )}

      {isError ? (
        <Text $color="muted">Could not load contracts.</Text>
      ) : contracts.length === 0 ? (
        <Text $color="muted">No contracts yet.</Text>
      ) : (
        <List>
          {contracts.map((contract) => (
            <Item key={contract.id}>
              <div>
                <Months>
                  {formatContractMonth(contract.start_month)} –{' '}
                  {contract.end_month ? formatContractMonth(contract.end_month) : 'ongoing'}
                </Months>
                <Text $size="xs" $color="muted">
                  {describeTerms(contract)}
                </Text>
              </div>
              {isContractLocked(contract) ? (
                <Text $size="xs" $color="muted">Locked</Text>
              ) : (
                <ButtonRow>
                  <Button variant="ghost" size="sm" onClick={() => open(contract)}>
                    Edit
                  </Button>
                  {isNewestContract(contract, contracts) && (
                    <Button variant="ghost" size="sm" onClick={() => deleteContract(contract)}>
                      Delete
                    </Button>
                  )}
                </ButtonRow>
              )}
            </Item>
          ))}
        </List>
      )}

      <UnbilledMonths clientId={clientId} />

      <Modal
        open={editing !== undefined}
        title={editing ? 'Edit Contract' : 'New Contract'}
        onClose={close}
      >
        <ContractForm
          clientId={clientId}
          contract={editing ?? undefined}
          error={error}
          onSave={save}
          onCancel={close}
        />
      </Modal>
    </Section>
  )
}

// Style Overrides
const Section = styled.div`
  margin-bottom: 1.25rem;
`

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.75rem;
`

const Title = styled.h4`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.sm};
  font-weight: ${({ theme }) => theme.fontWeights.medium};
  color: ${({ theme }) => theme.colors.secondary};
`

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`

const Item = styled.li`
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: ${({ theme }) => theme.radii.lg};
  border: 1px solid ${({ theme }) => theme.colors.border};
  padding: 0.75rem 1rem;
`

const Months = styled.span`
  font-size: ${({ theme }) => theme.fontSizes.sm};
  font-weight: ${({ theme }) => theme.fontWeights.medium};
  color: ${({ theme }) => theme.colors.secondary};
`
