'use client'

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { notifyDataUpdated } from '@/lib/data-events'
import type { NewEntryRelation, NewFieldDefinition, NewRelationDefinition } from '../types'
import {
  createEntryRelation,
  createEntryRelationPair,
  createFieldDefinition,
  createRelationDefinition,
  getEntryRelation,
  getFieldDefinition,
  getRelationDefinition,
  listAllFieldDefinitions,
  listEntryRelations,
  listFieldDefinitions,
  listRelationDefinitions,
  moveEntryRelation,
  moveEntryRelations,
  reorderEntryRelations,
  reorderFieldDefinitions,
  replaceEntryRelations,
  softDeleteEntryRelation,
  softDeleteEntryRelations,
  softDeleteFieldDefinition,
  softDeleteRelationDefinition,
  updateEntryRelation,
  updateFieldDefinition,
  updateRelationDefinition,
} from '../services'
import { encyclopediaKeys } from './useEncyclopedia'

async function refresh(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: encyclopediaKeys.all })
  notifyDataUpdated()
}

export function useFieldDefinitions(definitionId: string, includeDeleted = false) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'fields', definitionId, { includeDeleted }],
    queryFn: () => listFieldDefinitions(definitionId, includeDeleted),
    enabled: definitionId !== '',
  })
}

export function useAllFieldDefinitions(includeDeleted = false) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'fields', '*', { includeDeleted }],
    queryFn: () => listAllFieldDefinitions(includeDeleted),
  })
}

export function useFieldDefinition(id: string | null) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'field', id ?? ''],
    queryFn: () => getFieldDefinition(id ?? ''),
    enabled: id !== null,
  })
}

export function useCreateFieldDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: NewFieldDefinition) => createFieldDefinition(input),
    onSuccess: () => refresh(queryClient),
  })
}

export function useUpdateFieldDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Parameters<typeof updateFieldDefinition>[1] }) =>
      updateFieldDefinition(id, changes),
    onSuccess: () => refresh(queryClient),
  })
}

export function useSoftDeleteFieldDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: softDeleteFieldDefinition,
    onSuccess: () => refresh(queryClient),
  })
}

export function useReorderFieldDefinitions() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: readonly string[]) => reorderFieldDefinitions(ids),
    onSuccess: () => refresh(queryClient),
  })
}

export function useRelationDefinitions(definitionId: string, includeDeleted = false) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'relation-definitions', definitionId, { includeDeleted }],
    queryFn: () => listRelationDefinitions(definitionId, includeDeleted),
    enabled: definitionId !== '',
  })
}

export function useRelationDefinition(id: string | null) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'relation-definition', id ?? ''],
    queryFn: () => getRelationDefinition(id ?? ''),
    enabled: id !== null,
  })
}

export function useCreateRelationDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: NewRelationDefinition) => createRelationDefinition(input),
    onSuccess: () => refresh(queryClient),
  })
}

export function useUpdateRelationDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Parameters<typeof updateRelationDefinition>[1] }) =>
      updateRelationDefinition(id, changes),
    onSuccess: () => refresh(queryClient),
  })
}

export function useSoftDeleteRelationDefinition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: softDeleteRelationDefinition,
    onSuccess: () => refresh(queryClient),
  })
}

export function useEntryRelations(sourceEntryId: string, includeDeleted = false) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'entry-relations', sourceEntryId, { includeDeleted }],
    queryFn: () => listEntryRelations(sourceEntryId, includeDeleted),
    enabled: sourceEntryId !== '',
  })
}

export function useEntryRelation(id: string | null) {
  return useQuery({
    queryKey: [...encyclopediaKeys.all, 'entry-relation', id ?? ''],
    queryFn: () => getEntryRelation(id ?? ''),
    enabled: id !== null,
  })
}

export function useCreateEntryRelationPair() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createEntryRelationPair,
    onSuccess: () => refresh(queryClient),
  })
}

export function useCreateEntryRelation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: NewEntryRelation) => createEntryRelation(input),
    onSuccess: () => refresh(queryClient),
  })
}

export function useReplaceEntryRelations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      sourceEntryId,
      fieldDefinitionId,
      references,
    }: {
      sourceEntryId: string
      fieldDefinitionId: string
      references: Parameters<typeof replaceEntryRelations>[2]
    }) => replaceEntryRelations(sourceEntryId, fieldDefinitionId, references),
    onSuccess: () => refresh(queryClient),
  })
}

export function useUpdateEntryRelation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Parameters<typeof updateEntryRelation>[1] }) =>
      updateEntryRelation(id, changes),
    onSuccess: () => refresh(queryClient),
  })
}

/** 拖动连线端点：把一条关系改接到别的条目（不换关系字段 = 不换语义）。 */
export function useMoveEntryRelation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      next,
    }: {
      id: string
      next: Parameters<typeof moveEntryRelation>[1]
    }) => moveEntryRelation(id, next),
    onSuccess: () => refresh(queryClient),
  })
}

export function useMoveEntryRelations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: moveEntryRelations,
    onSuccess: () => refresh(queryClient),
  })
}

export function useSoftDeleteEntryRelations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: softDeleteEntryRelations,
    onSuccess: () => refresh(queryClient),
  })
}

export function useSoftDeleteEntryRelation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: softDeleteEntryRelation,
    onSuccess: () => refresh(queryClient),
  })
}

export function useReorderEntryRelations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: readonly string[]) => reorderEntryRelations(ids),
    onSuccess: () => refresh(queryClient),
  })
}
