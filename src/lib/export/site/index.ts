import { loadProjectionRows } from '@/lib/encyclopedia/projection-queries'
import {
  collectEncyclopediaEntryImageRefs,
  collectProjectMetaImageRefs,
} from '@/lib/image-refs'
import { db } from '@/lib/db'
import { downloadText } from '../download'
import { urlToDataUri } from '../payload'
import { buildUnifiedSite } from './unified'

export { buildUnifiedSite } from './unified'
export type { UnifiedSiteOptions } from './unified'
export { renderRichText, plainTextOf, hasRichText, escapeHtml } from './render'

/**
 * Builds one hash-routed HTML file from the unified encyclopedia tables.
 *
 * The legacy site renderer was deleted together with the legacy four tables: there is no second
 * data model to fall back to, so an empty library simply produces an empty site.
 */
export async function buildStaticSite(): Promise<string> {
  const [rows, metaRows] = await Promise.all([
    loadProjectionRows(),
    db.meta.toArray(),
  ])
  const meta = metaRows[0] ?? null
  const images = new Map<string, string>()

  const urls = new Set<string>()
  for (const entry of rows.entries) {
    if (entry.deleted) continue
    for (const ref of collectEncyclopediaEntryImageRefs(entry)) urls.add(ref.url)
  }
  if (meta !== null) for (const ref of collectProjectMetaImageRefs(meta)) urls.add(ref.url)
  for (const url of [...urls].filter((value) => !value.startsWith('data:')).sort()) {
    const dataUri = await urlToDataUri(url)
    if (dataUri !== null) images.set(url, dataUri)
  }
  return buildUnifiedSite(rows, {
    images,
    title: meta?.worldName,
    tagline: meta?.tagline,
    coverUrl: meta?.coverUrl,
  })
}

/** Exports and downloads the static display site. */
export async function exportStaticSite(): Promise<string> {
  const html = await buildStaticSite()
  await downloadText(html, 'index.html', 'text/html')
  return 'index.html'
}
