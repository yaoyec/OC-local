'use client'

import { useMemo } from 'react'
import { ArrowRight, Clock3, Plus } from 'lucide-react'
import { CategoryIcon } from '@/features/categories/components/category-icon'
import { useProjectMeta } from '@/features/project/hooks/useProjectMeta'
import {
  useCreateEncyclopediaEntry,
  useEncyclopediaProjectionRows,
  useEncyclopediaProjectionSnapshot,
  type EntryRef,
  type EncyclopediaDefinition,
  type EncyclopediaEntry,
  type EncyclopediaProjectionSchema,
  type ProjectedEntrySummary,
} from '@/lib/encyclopedia'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import { collectEncyclopediaEntryImageRefs } from '@/lib/image-refs'
import { resolveImageUrl } from '@/lib/image-service'
import { usePeriods } from '@/features/periods'
import { WorldHeader } from './WorldHeader'
import {
  BTN_QUIET,
  EMPTY_HINT,
  ICON_BTN_MD,
  LOADING_TEXT,
  PAGE_TITLE,
  ROUND_CONTROL,
  ROUND_ITEM,
  SECTION_TITLE_BARE,
} from '@/lib/ui-tokens'

interface DashboardProps {
  onNavigate: (ref: EntryRef) => void
  onOpenDefinition: (definitionId: string) => void
  onOpenTimeline: () => void
}

const IMAGE_ROLES = ['avatar', 'flag', 'cover', 'header-image', 'gallery'] as const

function firstSemanticImage(
  entry: EncyclopediaEntry | undefined,
  schema: EncyclopediaProjectionSchema | undefined,
): string | undefined {
  if (entry === undefined || schema === undefined) return undefined
  const refs = collectEncyclopediaEntryImageRefs(entry)
  for (const role of IMAGE_ROLES) {
    for (const ref of refs) {
      if (ref.category !== 'field' || ref.fieldDefinitionId === undefined) continue
      const field = schema.fieldDefinitionById.get(ref.fieldDefinitionId)
      if (
        field?.encyclopediaDefinitionId === entry.encyclopediaDefinitionId
        && field.metadata?.semanticRole === role
      ) return ref.url
    }
  }
  return refs.find((ref) => ref.category === 'header')?.url
}

function entryDetails(entry: ProjectedEntrySummary): string[] {
  const details: string[] = []
  if (entry.temporal?.start) details.push(entry.temporal.start)
  if (entry.temporal?.end && entry.temporal.end !== entry.temporal.start) {
    details.push(entry.temporal.end)
  }
  if (entry.location) details.push(entry.location)
  if (entry.summary) details.push(entry.summary)
  return details.slice(0, 2)
}

function entryCountLabel(count: number): string {
  return `${count} 条`
}

export function Dashboard({ onNavigate, onOpenDefinition, onOpenTimeline }: DashboardProps) {
  const projectionQuery = useEncyclopediaProjectionSnapshot()
  const rowsQuery = useEncyclopediaProjectionRows()
  const createEntry = useCreateEncyclopediaEntry()
  const { meta, save: saveMeta } = useProjectMeta()
  const { periods } = usePeriods()
  const snapshot = projectionQuery.data

  const sourceEntryById = useMemo(
    () => new Map((rowsQuery.data?.entries ?? []).map((entry) => [entry.id, entry])),
    [rowsQuery.data?.entries],
  )
  const counts = useMemo(() => {
    const result = new Map<string, number>()
    for (const definition of snapshot?.schema.definitions ?? []) result.set(definition.id, 0)
    for (const entry of snapshot?.entries ?? []) {
      result.set(entry.ref.definitionId, (result.get(entry.ref.definitionId) ?? 0) + 1)
    }
    return result
  }, [snapshot])
  const recentEntries = useMemo(
    () => [...(snapshot?.entries ?? [])]
      .sort((left, right) => right.updatedAt - left.updatedAt || left.ref.entryId.localeCompare(right.ref.entryId))
      .slice(0, 8),
    [snapshot],
  )

  const create = async (definition: EncyclopediaDefinition) => {
    const entry = await createEntry.mutateAsync({
      encyclopediaDefinitionId: definition.id,
      title: '',
      aliases: [],
      body: '',
      values: {},
      tagIds: [],
      order: counts.get(definition.id) ?? 0,
    })
    onNavigate({ definitionId: definition.id, entryId: entry.id })
  }

  const loading = projectionQuery.isLoading || rowsQuery.isLoading
  const failed = projectionQuery.isError || rowsQuery.isError
  const definitions = snapshot?.schema.definitions ?? []
  const coverUrl = meta.coverUrl === '' ? null : resolveImageUrl(meta.coverUrl, 'cover')

  return (
    <div className="min-h-full bg-paper pb-24 md:pb-8">
      <div className="md:hidden h-[calc(60px+var(--safe-top))] shrink-0" />

      <WorldHeader
        meta={meta}
        coverUrl={coverUrl}
        periods={periods}
        save={saveMeta}
        onOpenTimeline={onOpenTimeline}
      />

      <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-6 md:px-8 md:py-8">
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className={PAGE_TITLE}>百科</h2>
            <span className="text-[12px] text-ink-faint">{definitions.length} 个分类</span>
          </div>
          {loading ? (
            <div className="py-10 text-center"><span className={LOADING_TEXT}>加载中…</span></div>
          ) : failed ? (
            <div className="py-10 text-center text-sm text-error">百科数据加载失败</div>
          ) : definitions.length === 0 ? (
            <div className="py-10 text-center"><span className={EMPTY_HINT}>暂无分类</span></div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {definitions.map((definition) => (
                <article key={definition.id} className={`flex items-center gap-3 bg-paper-card p-3 ${ROUND_ITEM}`}>
                  <button
                    type="button"
                    onClick={() => onOpenDefinition(definition.id)}
                    className={`flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:bg-[var(--oc-hover)] ${ROUND_CONTROL}`}
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-paper-alt text-ink-muted">
                      <CategoryIcon name={definition.icon ?? 'Box'} size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{catalogDisplayName(definition)}</span>
                      <span className="text-[12px] text-ink-faint">{entryCountLabel(counts.get(definition.id) ?? 0)}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { void create(definition) }}
                    disabled={createEntry.isPending}
                    className={ICON_BTN_MD}
                    aria-label={`新建${catalogDisplayName(definition)}条目`}
                    title={`新建${definition.name}条目`}
                  >
                    <Plus size={16} strokeWidth={2} />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>

        {definitions.length > 0 ? (
          <section>
            <h2 className={`${SECTION_TITLE_BARE} mb-3`}>快速新建</h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {definitions.map((definition) => (
                <button
                  type="button"
                  key={definition.id}
                  onClick={() => { void create(definition) }}
                  disabled={createEntry.isPending}
                  className={BTN_QUIET}
                >
                  <Plus size={14} strokeWidth={2} />
                  {catalogDisplayName(definition)}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className={SECTION_TITLE_BARE}>最近更新</h2>
            <Clock3 size={15} strokeWidth={2} className="text-ink-faint" />
          </div>
          {recentEntries.length === 0 && !loading ? (
            <div className="border-t border-line py-10 text-center"><span className={EMPTY_HINT}>暂无条目</span></div>
          ) : (
            <div className="border-t border-line">
              {recentEntries.map((entry) => {
                const source = sourceEntryById.get(entry.ref.entryId)
                const image = firstSemanticImage(source, snapshot?.schema)
                const details = entryDetails(entry)
                return (
                  <button
                    type="button"
                    key={entry.ref.entryId}
                    onClick={() => onNavigate(entry.ref)}
                    className="group flex w-full items-center gap-3 border-b border-line py-3 text-left transition-colors hover:bg-[var(--oc-hover)]"
                  >
                    {image ? (
                      <span className={`relative h-11 w-11 shrink-0 overflow-hidden bg-paper-card ${ROUND_ITEM}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={resolveImageUrl(image, 'cover')} alt="" className="h-full w-full object-cover" />
                      </span>
                    ) : (
                      <span className={`grid h-11 w-11 shrink-0 place-items-center bg-paper-card text-ink-faint ${ROUND_ITEM}`}>
                        <CategoryIcon name={entry.definition.icon ?? 'Box'} size={17} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink">{entry.title || '未命名条目'}</span>
                        {entry.major ? <span className="shrink-0 text-[11px] text-ink-faint">主要</span> : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-ink-faint">
                        {[entry.definition.name, ...details].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <ArrowRight size={14} strokeWidth={2} className="shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5" />
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
