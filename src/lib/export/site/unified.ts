import type { EncyclopediaEntry, StoredFieldValue } from '@/lib/encyclopedia/types'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import {
  buildActiveEncyclopediaView,
  fieldValueText,
  relationLabel,
  relationTargetLabel,
  sectionKey,
  unresolvedProvenanceText,
  type EncyclopediaExportRows,
} from '../encyclopedia'
import { escapeHtml, hasRichText, renderRichText, type RenderOptions } from './render'
import { SITE_CSS } from './styles'

export interface UnifiedSiteOptions {
  images: Map<string, string>
  title?: string
  tagline?: string
  coverUrl?: string
  exportedAt?: number
}

function routeId(value: string): string {
  return encodeURIComponent(value)
}

function imageValueHtml(value: StoredFieldValue, images: ReadonlyMap<string, string>): string {
  if (value.type !== 'image') return escapeHtml(fieldValueText(value))
  return `<div class="gallery">${value.value.map((image) => {
    const src = images.get(image.url) ?? image.url
    const caption = [image.caption, image.role].filter(Boolean).join(' · ')
    return `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(image.caption ?? '')}" loading="lazy">${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`
  }).join('')}</div>`
}

function bodyText(entry: EncyclopediaEntry): string {
  const source = entry.body.trim()
  if (source === '') return ''
  if (!hasRichText(source)) return source
  try {
    const parsed: unknown = JSON.parse(source)
    const visit = (value: unknown): string => {
      if (Array.isArray(value)) return value.map(visit).join(' ')
      if (value === null || typeof value !== 'object') return ''
      const record = value as Record<string, unknown>
      const own = typeof record.text === 'string' ? record.text : ''
      return [own, visit(record.content)].filter(Boolean).join(' ')
    }
    return visit(parsed).replace(/\s+/g, ' ').trim()
  } catch {
    return source
  }
}

function shortText(entry: EncyclopediaEntry): string {
  const text = bodyText(entry).replace(/\s+/g, ' ')
  return text.length > 90 ? `${text.slice(0, 90)}…` : text
}

/** Native, deterministic single-file site for the five-table encyclopedia model. */
export function buildUnifiedSite(rows: EncyclopediaExportRows, options: UnifiedSiteOptions): string {
  const view = buildActiveEncyclopediaView(rows)
  const title = options.title?.trim() || 'OC Studio'
  const tagline = options.tagline?.trim() ?? ''
  const images = options.images
  const cover = options.coverUrl ? images.get(options.coverUrl) ?? options.coverUrl : ''
  const exportedAt = options.exportedAt ?? Date.now()
  const renderOptions: RenderOptions = {
    resolveImage: (src) => images.get(src) ?? src,
  }
  const page = (route: string, html: string): string => `<section class="page" data-route="${escapeHtml(route)}">${html}</section>`
  const entryRoute = (entry: EncyclopediaEntry): string => `definition/${routeId(entry.encyclopediaDefinitionId)}/${routeId(entry.id)}`
  const entryLink = (entry: EncyclopediaEntry): string => `<a class="ref" href="#/${entryRoute(entry)}">${escapeHtml(entry.title || '未命名')}</a>`
  const activeEntries = view.entries.filter((entry) => view.definitionById.has(entry.encyclopediaDefinitionId))

  const home = `
    ${cover ? `<img class="cover" src="${escapeHtml(cover)}" alt="">` : ''}
    <h1 class="page-title">${escapeHtml(title)}</h1>
    ${tagline ? `<p class="page-sub">${escapeHtml(tagline)}</p>` : ''}
    <div class="stats">
      <div class="stat"><div class="num">${view.definitions.length}</div><div class="label">百科</div></div>
      <div class="stat"><div class="num">${activeEntries.length}</div><div class="label">条目</div></div>
      <a class="stat" href="#/relations"><div class="num">${view.entryRelations.length}</div><div class="label">关系</div></a>
    </div>
    ${view.definitions.length === 0 ? '<div class="empty">这个世界还没有内容</div>' : ''}
  `

  const definitionPages: string[] = []
  const entryPages: string[] = []
  for (const definition of view.definitions) {
    const entries = view.entriesByDefinitionId.get(definition.id) ?? []
    const route = `definition/${routeId(definition.id)}`
    definitionPages.push(page(route, `
      <h1 class="page-title">${escapeHtml(catalogDisplayName(definition))}</h1>
      <p class="page-sub">共 ${entries.length} 条</p>
      ${entries.length === 0 ? '<div class="empty">还没有条目</div>' : `<div class="grid" style="margin-top:22px">${entries.map((entry) => {
        const thumb = entry.header ? images.get(entry.header) ?? entry.header : ''
        return `<a class="card" href="#/${entryRoute(entry)}">${thumb ? `<img class="thumb" src="${escapeHtml(thumb)}" alt="" loading="lazy">` : ''}<div class="name">${escapeHtml(entry.title || '未命名')}</div><div class="meta">${escapeHtml(shortText(entry))}</div></a>`
      }).join('')}</div>`}
    `))

    for (const entry of entries) {
      const sections: string[] = []
      for (const section of view.sectionsByDefinitionId.get(definition.id) ?? []) {
        const rowsHtml: string[] = []
        for (const field of view.fieldsBySectionKey.get(sectionKey(definition.id, section.id)) ?? []) {
          const value = entry.values[field.id]
          if (value === undefined) continue
          rowsHtml.push(`<div class="field"><div class="key">${escapeHtml(field.label)}</div><div class="val">${imageValueHtml(value, images)}</div></div>`)
        }
        const relations = (view.outgoingByEntryId.get(entry.id) ?? []).filter((relation) => {
          return view.fieldById.get(relation.fieldDefinitionId)?.sectionId === section.id
        })
        if (relations.length > 0) {
          rowsHtml.push(...relations.map((relation) => {
            const target = relation.targetEntryId === undefined ? undefined : view.entryById.get(relation.targetEntryId)
            const targetText = relationTargetLabel(relation, view.entryById, view.allEntryById)
            const targetHtml = target === undefined ? escapeHtml(targetText) : entryLink(target)
            const provenance = unresolvedProvenanceText(relation)
            return `<div class="field"><div class="key">${escapeHtml(relationLabel(relation, view))}</div><div class="val">→ ${targetHtml}${provenance ? `<div class="note">未解析来源：${escapeHtml(provenance)}</div>` : ''}</div></div>`
          }))
        }
        if (rowsHtml.length > 0) sections.push(`<h2 class="section-title">${escapeHtml(section.title)}</h2><div class="fields">${rowsHtml.join('')}</div>`)
      }

      const knownFields = view.fieldById
      const orphanValues = Object.keys(entry.values).filter((fieldId) => !knownFields.has(fieldId)).sort()
      if (orphanValues.length > 0) {
        sections.push(`<h2 class="section-title">未识别字段</h2><div class="fields">${orphanValues.map((fieldId) => `<div class="field"><div class="key">${escapeHtml(fieldId)}</div><div class="val">${imageValueHtml(entry.values[fieldId], images)}</div></div>`).join('')}</div>`)
      }
      const activeSectionIds = new Set((view.sectionsByDefinitionId.get(definition.id) ?? []).map((section) => section.id))
      const unsectioned = (view.outgoingByEntryId.get(entry.id) ?? []).filter((relation) => {
        const field = view.fieldById.get(relation.fieldDefinitionId)
        return field === undefined || !activeSectionIds.has(field.sectionId)
      })
      if (unsectioned.length > 0) {
        sections.push(`<h2 class="section-title">关系</h2><table class="rel-table"><tbody>${unsectioned.map((relation) => {
          const target = relation.targetEntryId === undefined ? undefined : view.entryById.get(relation.targetEntryId)
          const targetHtml = target === undefined
            ? escapeHtml(relationTargetLabel(relation, view.entryById, view.allEntryById))
            : entryLink(target)
          return `<tr><td>${escapeHtml(relationLabel(relation, view))}</td><td>→</td><td>${targetHtml}</td></tr>`
        }).join('')}</tbody></table>`)
      }
      const body = entry.body.trim() === ''
        ? ''
        : hasRichText(entry.body)
          ? `<div class="doc">${renderRichText(entry.body, renderOptions)}</div>`
          : `<div class="doc"><p>${escapeHtml(entry.body).replace(/\r?\n/g, '<br>')}</p></div>`
      const header = entry.header ? images.get(entry.header) ?? entry.header : ''
      entryPages.push(page(entryRoute(entry), `
        <a class="crumb" href="#/${route}">← ${escapeHtml(catalogDisplayName(definition))}</a>
        ${header ? `<img class="banner" src="${escapeHtml(header)}" alt="">` : ''}
        <h1 class="page-title">${escapeHtml(entry.title || '未命名')}</h1>
        ${entry.aliases.length > 0 ? `<p class="page-sub">${escapeHtml(entry.aliases.join('、'))}</p>` : ''}
        <div class="fields"><div class="field"><div class="key">稳定 ID</div><div class="val"><code>${escapeHtml(entry.id)}</code></div></div></div>
        ${sections.join('')}
        ${body}
      `))
    }
  }

  const relationRows = view.entryRelations.map((relation) => {
    const source = view.entryById.get(relation.sourceEntryId)
    const target = relation.targetEntryId === undefined ? undefined : view.entryById.get(relation.targetEntryId)
    const sourceHtml = source === undefined ? escapeHtml(`${relation.sourceEntryId}（缺失）`) : entryLink(source)
    const targetHtml = target === undefined
      ? escapeHtml(relationTargetLabel(relation, view.entryById, view.allEntryById))
      : entryLink(target)
    const provenance = unresolvedProvenanceText(relation)
    return `<tr><td>${sourceHtml}</td><td>${escapeHtml(relationLabel(relation, view))}</td><td>${targetHtml}${provenance ? `<div class="note">未解析来源：${escapeHtml(provenance)}</div>` : ''}</td></tr>`
  }).join('')
  const relations = page('relations', `<h1 class="page-title">关系</h1>${relationRows ? `<table class="rel-table"><thead><tr><th>来源</th><th>关系</th><th>目标</th></tr></thead><tbody>${relationRows}</tbody></table>` : '<div class="empty">还没有关系数据</div>'}`)
  const navItems = view.definitions.map((definition) => ({
    route: `definition/${routeId(definition.id)}`,
    label: catalogDisplayName(definition),
    count: (view.entriesByDefinitionId.get(definition.id) ?? []).length,
  }))
  const date = Number.isFinite(exportedAt) ? new Date(exportedAt).toISOString().slice(0, 10) : ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(tagline || `${title} — 世界观设定集`)}">
<style>${SITE_CSS}</style>
</head>
<body>
<div class="layout">
  <aside class="sidebar">
    <a class="brand" href="#/"><div class="world">${escapeHtml(title)}</div>${tagline ? `<div class="tagline">${escapeHtml(tagline)}</div>` : ''}</a>
    <nav class="nav">
      <a href="#/" data-nav="home"><span>概览</span></a>
      ${navItems.map((item) => `<a href="#/${item.route}" data-nav="${escapeHtml(item.route)}"><span>${escapeHtml(item.label)}</span><span class="count">${item.count}</span></a>`).join('')}
      <a href="#/relations" data-nav="relations"><span>关系</span><span class="count">${view.entryRelations.length}</span></a>
    </nav>
  </aside>
  <main class="main">
    ${page('home', home)}
    ${definitionPages.join('\n')}
    ${entryPages.join('\n')}
    ${relations}
    <div class="footer">由 OC Studio 导出${date ? ` · ${escapeHtml(date)}` : ''}</div>
  </main>
</div>
<script>
(function () {
  var pages = {};
  var nodes = document.querySelectorAll('[data-route]');
  for (var i = 0; i < nodes.length; i++) pages[nodes[i].getAttribute('data-route')] = nodes[i];
  function show() {
    var key = (location.hash || '').replace(/^#\\/?/, '');
    if (key === '' || key === '/') key = 'home';
    var target = pages[key] || pages['home'];
    for (var k in pages) pages[k].hidden = pages[k] !== target;
    var links = document.querySelectorAll('[data-nav]');
    var navKey = key.indexOf('definition/') === 0 ? key.split('/').slice(0, 2).join('/') : key;
    for (var j = 0; j < links.length; j++) {
      var on = links[j].getAttribute('data-nav') === navKey;
      if (on) links[j].classList.add('on'); else links[j].classList.remove('on');
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', show);
  show();
})();
</script>
</body>
</html>`
}
