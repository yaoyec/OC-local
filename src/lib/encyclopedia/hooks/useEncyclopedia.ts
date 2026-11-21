'use client'

import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { notifyDataUpdated } from '@/lib/data-events'
import type {
  EncyclopediaDefinition,
  FieldDefinition,
  NewEncyclopediaDefinition,
  NewEncyclopediaEntry,
} from '../types'
import {
  createEncyclopediaDefinition,
  createEntry,
  getEncyclopediaDefinition,
  getEntry,
  listEncyclopediaDefinitions,
  listEntries,
  reorderEncyclopediaDefinitions,
  reorderEntries,
  saveEncyclopediaCatalogRuntime,
  saveEncyclopediaEntryRuntime,
  softDeleteEncyclopediaDefinition,
  softDeleteEntry,
  updateEncyclopediaDefinition,
  updateEntry,
} from '../services'

export const encyclopediaKeys = {
  all: ['encyclopedia'] as const,
  definitions: () => [...encyclopediaKeys.all, 'definitions'] as const,
  definition: (id: string) => [...encyclopediaKeys.definitions(), id] as const,
  entries: (definitionId: string) => [...encyclopediaKeys.all, 'entries', definitionId] as const,
  entry: (id: string) => [...encyclopediaKeys.all, 'entry', id] as const,
}

async function refresh(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: encyclopediaKeys.all })
  notifyDataUpdated()
}

export function useEncyclopediaDefinitions(includeDeleted = false) {
  return useQuery({
    queryKey: [...encyclopediaKeys.definitions(), { includeDeleted }],
    queryFn: () => listEncyclopediaDefinitions(includeDeleted),
  })
}

export function useEncyclopediaDefinition(id: string | null) {
  return useQuery({
    queryKey: encyclopediaKeys.definition(id ?? ''),
    // 再兜一层 ?? null：queryFn 绝不能返回 undefined，否则 TanStack Query 会抛错
    queryFn: async () => (await getEncyclopediaDefinition(id ?? '')) ?? null,
    enabled: id !== null,
  })
}

export function useCreateEncyclopediaDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: NewEncyclopediaDefinition) => createEncyclopediaDefinition(input),
    onSuccess: () => refresh(queryClient),
  })
}

export function useUpdateEncyclopediaDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      changes,
    }: {
      id: string
      changes: Parameters<typeof updateEncyclopediaDefinition>[1]
    }) => updateEncyclopediaDefinition(id, changes),
    onSuccess: () => refresh(queryClient),
  })
}

export function useSoftDeleteEncyclopediaDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: softDeleteEncyclopediaDefinition,
    onSuccess: () => refresh(queryClient),
  })
}

export function useReorderEncyclopediaDefinitions() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: readonly string[]) => reorderEncyclopediaDefinitions(ids),
    onSuccess: () => refresh(queryClient),
  })
}

export function useEncyclopediaEntries(definitionId: string, includeDeleted = false) {
  return useQuery({
    queryKey: [...encyclopediaKeys.entries(definitionId), { includeDeleted }],
    queryFn: () => listEntries(definitionId, includeDeleted),
    enabled: definitionId !== '',
  })
}

export function useEncyclopediaEntriesByDefinitionIds(definitionIds: readonly string[]) {
  return useQueries({
    queries: definitionIds.map((definitionId) => ({
      queryKey: [...encyclopediaKeys.entries(definitionId), { includeDeleted: false }],
      queryFn: () => listEntries(definitionId),
      enabled: definitionId !== '',
    })),
  })
}

export function useEncyclopediaEntry(id: string | null) {
  return useQuery({
    queryKey: encyclopediaKeys.entry(id ?? ''),
    // 同上：查不到（未落库的新条目 / 已删除）必须是 null，不能是 undefined
    queryFn: async () => (await getEntry(id ?? '')) ?? null,
    enabled: id !== null,
  })
}

export function useCreateEncyclopediaEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: NewEncyclopediaEntry) => createEntry(input),
    onSuccess: () => refresh(queryClient),
  })
}

export function useUpdateEncyclopediaEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Parameters<typeof updateEntry>[1] }) =>
      updateEntry(id, changes),
    onSuccess: () => refresh(queryClient),
  })
}

export function useSaveEncyclopediaCatalogRuntime() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (model: { definition: EncyclopediaDefinition; fields: FieldDefinition[] }) =>
      saveEncyclopediaCatalogRuntime(model),
    onSuccess: () => refresh(queryClient),
  })
}

export function useSaveEncyclopediaEntryRuntime() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: saveEncyclopediaEntryRuntime,
    onSuccess: () => refresh(queryClient),
  })
}

export function useSoftDeleteEncyclopediaEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: softDeleteEntry,
    onSuccess: () => refresh(queryClient),
  })
}

export function useReorderEncyclopediaEntries() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: readonly string[]) => reorderEntries(ids),
    onSuccess: () => refresh(queryClient),
  })
}
