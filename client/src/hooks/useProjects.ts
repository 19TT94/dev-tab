import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

// Hooks
import { useAuth } from './useAuth'

// Utils
import { PROJECT_COLUMNS, PROJECT_WITH_CLIENT } from '../lib/columns'
import { isMockMode } from '../lib/config'
import { mockStore } from '../lib/mockStore'
import { supabase } from '../lib/supabase'

// Types
import type { Project, ProjectWithClient } from '../types/database'

export function useProjects(includeArchived = false) {
  const { user } = useAuth()

  return useQuery({
    queryKey: ['projects', user?.id, includeArchived],
    queryFn: async () => {
      if (isMockMode) return mockStore.getProjects(includeArchived)
      let query = supabase
        .from('projects')
        .select(PROJECT_WITH_CLIENT)
        .order('name')

      if (!includeArchived) {
        query = query.eq('archived', false)
      }

      const { data, error } = await query
      if (error) throw error
      // Untyped client: it guesses `clients` is a list, but each project has one.
      return data as unknown as ProjectWithClient[]
    },
    enabled: !!user,
  })
}

export function useProjectMutations() {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['projects'] })

  const create = useMutation({
    mutationFn: async (input: {
      client_id: string
      name: string
    }) => {
      if (isMockMode) return mockStore.createProject(input)
      const { data, error } = await supabase
        .from('projects')
        .insert({ ...input, user_id: user!.id })
        .select(PROJECT_COLUMNS)
        .single()
      if (error) throw error
      return data as Project
    },
    onSuccess: invalidate,
  })

  const update = useMutation({
    mutationFn: async (input: {
      id: string
      name: string
      archived?: boolean
    }) => {
      if (isMockMode) return mockStore.updateProject(input)
      const { id, ...rest } = input
      const { data, error } = await supabase
        .from('projects')
        .update(rest)
        .eq('id', id)
        .select(PROJECT_COLUMNS)
        .single()
      if (error) throw error
      return data as Project
    },
    onSuccess: invalidate,
  })

  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (isMockMode) return mockStore.deleteProject(id)
      const { error } = await supabase.from('projects').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  return { create, update, remove }
}
