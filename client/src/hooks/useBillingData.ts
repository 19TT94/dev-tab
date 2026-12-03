import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

// Hooks
import { useAuth } from './useAuth'

// Utils
import { isMockMode } from '../lib/config'
import { isMonthInvoiced } from '../lib/billing'
import { mockStore } from '../lib/mockStore'
import { supabase } from '../lib/supabase'

// Types
import type { BillingData } from '../lib/billing'
import type { UnbilledMonth } from '../types/database'

const EMPTY: BillingData = { contracts: [], unbilledMonths: [], invoices: [] }

async function fetchBillingData(): Promise<BillingData> {
  if (isMockMode) return mockStore.getBillingData()
  const [contracts, unbilled, invoices] = await Promise.all([
    supabase.from('client_contracts').select('*'),
    supabase.from('client_unbilled_months').select('client_id, month'),
    supabase.from('invoices').select('client_id, period_start, period_end'),
  ])
  const error = contracts.error ?? unbilled.error ?? invoices.error
  if (error) throw error
  return {
    contracts: contracts.data!,
    unbilledMonths: unbilled.data!,
    invoices: invoices.data!,
  }
}

/** What pricing needs besides time entries. Don't show amounts until `isReady`. */
export function useBillingData() {
  const { user } = useAuth()
  const query = useQuery({
    queryKey: ['billing', user?.id],
    queryFn: fetchBillingData,
    enabled: !!user,
  })
  return { data: query.data ?? EMPTY, isReady: query.isSuccess, isError: query.isError }
}

export function useUnbilledMonths(clientId: string) {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['unbilled_months', clientId],
    queryFn: async (): Promise<UnbilledMonth[]> => {
      if (isMockMode) return mockStore.getUnbilledMonths(clientId)
      const { data, error } = await supabase
        .from('client_unbilled_months')
        .select('*')
        .eq('client_id', clientId)
        .order('month')
      if (error) throw error
      return data
    },
    enabled: !!user,
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['unbilled_months'] })
    queryClient.invalidateQueries({ queryKey: ['billing'] })
  }

  const add = useMutation({
    mutationFn: async (month: string) => {
      const { invoices } = await fetchBillingData()
      if (isMonthInvoiced(invoices, clientId, month)) {
        throw new Error('That month is already on an invoice.')
      }
      if (isMockMode) return mockStore.addUnbilledMonth(clientId, month)
      const { error } = await supabase
        .from('client_unbilled_months')
        .insert({ user_id: user!.id, client_id: clientId, month })
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (isMockMode) return mockStore.removeUnbilledMonth(id)
      const { error } = await supabase.from('client_unbilled_months').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  return { months: query.data ?? [], add, remove }
}
