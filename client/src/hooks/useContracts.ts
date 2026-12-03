import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

// Hooks
import { useAuth } from './useAuth'

// Utils
import { isMockMode } from '../lib/config'
import { isContractLocked, validateContract } from '../lib/contracts'
import { mockStore } from '../lib/mockStore'
import { supabase } from '../lib/supabase'

// Types
import type { ContractInput, ContractWithUsage } from '../types/database'

type ContractRow = Omit<ContractWithUsage, 'last_priced_month'> & {
  invoice_line_items: { invoices: { period_end: string } }[]
}

async function fetchContracts(clientId: string): Promise<ContractWithUsage[]> {
  if (isMockMode) return mockStore.getContracts(clientId)
  const { data, error } = await supabase
    .from('client_contracts')
    .select('*, invoice_line_items(invoices(period_end))')
    .eq('client_id', clientId)
    .order('start_month', { ascending: false })
  if (error) throw error
  return (data as unknown as ContractRow[]).map(({ invoice_line_items, ...contract }) => {
    const last = invoice_line_items.map((li) => li.invoices.period_end).sort().pop()
    return { ...contract, last_priced_month: last ? `${last.slice(0, 7)}-01` : null }
  })
}

export function useContracts(clientId: string) {
  const { user } = useAuth()

  return useQuery({
    queryKey: ['contracts', clientId],
    queryFn: () => fetchContracts(clientId),
    enabled: !!user,
  })
}

export function useContractMutations() {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['contracts'] })
    queryClient.invalidateQueries({ queryKey: ['billing'] })
  }

  // The database ends or reopens the previous contract through triggers.
  const create = useMutation({
    mutationFn: async (input: ContractInput) => {
      if (isMockMode) return void mockStore.createContract(input)
      const problem = validateContract(input, await fetchContracts(input.client_id))
      if (problem) throw new Error(problem)
      const { error } = await supabase
        .from('client_contracts')
        .insert({ ...input, user_id: user!.id })
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  const update = useMutation({
    mutationFn: async ({ id, input }: { id: string; input: ContractInput }) => {
      if (isMockMode) return void mockStore.updateContract(id, input)
      const problem = validateContract(input, await fetchContracts(input.client_id), id)
      if (problem) throw new Error(problem)
      const { error } = await supabase.from('client_contracts').update(input).eq('id', id)
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  const remove = useMutation({
    mutationFn: async (contract: ContractWithUsage) => {
      if (isMockMode) return mockStore.deleteContract(contract.id)
      if (isContractLocked(contract)) throw new Error('This contract is locked: invoices use it.')
      const { error } = await supabase.from('client_contracts').delete().eq('id', contract.id)
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  return { create, update, remove }
}
