'use client'

import type { EntryRef } from '@/lib/encyclopedia'
import { useLongPress } from '@/lib/useLongPress'
import type { AlbumEntry } from './useAlbumData'
import { albumRoleLabel, getEntryImageUrl } from './album-utils'

interface AlbumCardProps {
  entry: AlbumEntry
  isMobile: boolean
  onNavigate?: (ref: EntryRef) => void
  onLongPress?: () => void
  onViewImage: () => void
}

export function AlbumCard({ entry, isMobile, onNavigate, onLongPress, onViewImage }: AlbumCardProps) {
  const longPress = useLongPress({
    onLongPress: onLongPress ?? (() => undefined),
    enabled: isMobile && onLongPress !== undefined,
  })
  const imageUrl = getEntryImageUrl(entry)
  const canNavigate = entry.source === 'entry' && onNavigate !== undefined

  return (
    <article className="group relative aspect-square overflow-hidden rounded-item bg-paper-card">
      <button
        type="button"
        className="h-full w-full"
        onClick={onViewImage}
        {...(isMobile && onLongPress !== undefined ? longPress : {})}
        aria-label={`查看${entry.sourceName}的${albumRoleLabel(entry.role)}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt="" className="h-full w-full object-cover" />
      </button>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-2 pt-8 text-paper-fixed">
        {canNavigate ? (
          <button
            type="button"
            className="pointer-events-auto block max-w-full truncate text-left text-[12px] hover:underline"
            onClick={() => onNavigate(entry.ref)}
          >
            {entry.sourceName}
          </button>
        ) : (
          <span className="block truncate text-[12px]">{entry.sourceName}</span>
        )}
        <span className="block truncate text-[10px] opacity-75">{albumRoleLabel(entry.role)}</span>
      </div>
    </article>
  )
}
