import assert from 'node:assert/strict'
import { Schema } from '@tiptap/pm/model'
import {
  canonicalRichLinkAttrs,
  canonicalizeRichLinkNode,
  richLinkNodeAtPosition,
} from '../src/components/editor/rich-link-bridge'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'inline*' },
    text: { group: 'inline' },
    mention: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: {
        definitionId: { default: null },
        entryId: { default: null },
        id: { default: null },
        entityType: { default: null },
        label: { default: null },
        raw: { default: null },
      },
    },
    wikiLink: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: {
        definitionId: { default: null },
        entryId: { default: null },
        id: { default: null },
        label: { default: null },
        raw: { default: null },
      },
    },
  },
})

function main(): void {
  const legacyMention = {
    id: '7',
    entityType: 'character',
    label: 'Aster',
    raw: 'Characters/Aster|Aster',
    custom: 'keep-me',
  }
  const canonical = canonicalRichLinkAttrs(legacyMention, {
    definitionId: 'definition:characters',
    entryId: 'legacy:characters:7',
  })

  assert.equal(canonical.definitionId, 'definition:characters')
  assert.equal(canonical.entryId, 'legacy:characters:7')
  assert.equal(canonical.id, null)
  assert.equal(canonical.entityType, null)
  assert.equal(canonical.label, 'Aster')
  assert.equal(canonical.raw, 'Characters/Aster|Aster')
  assert.equal(canonical.custom, 'keep-me')

  const mention = schema.nodes.mention.create({
    id: '7',
    entityType: 'character',
    label: 'Aster',
    raw: 'Characters/Aster|Aster',
  })
  const wikiLink = schema.nodes.wikiLink.create({
    id: '9',
    label: 'Atlas',
    raw: 'Atlas#Map|Atlas',
  })
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('x'), mention, schema.text('y'), wikiLink]),
  ])

  const mentionAtPosition = richLinkNodeAtPosition(doc, 2)
  assert.equal(mentionAtPosition?.node.type.name, 'mention')
  assert.equal(mentionAtPosition?.attrs.raw, 'Characters/Aster|Aster')
  assert.equal(richLinkNodeAtPosition(doc, 1), null)

  const wikiAtPosition = richLinkNodeAtPosition(doc, 4)
  assert.equal(wikiAtPosition?.node.type.name, 'wikiLink')
  assert.equal(wikiAtPosition?.attrs.raw, 'Atlas#Map|Atlas')
  assert.equal(richLinkNodeAtPosition(doc, -1), null)
  assert.equal(richLinkNodeAtPosition(doc, doc.content.size), null)

  assert.ok(mentionAtPosition)
  let dispatched = false
  canonicalizeRichLinkNode({
    state: {
      doc,
      get tr() {
        const setNodeMarkup = (
          pos: number,
          type: typeof mention.type,
          attrs: Record<string, unknown>,
        ) => {
          assert.equal(pos, 2)
          assert.equal(type.name, 'mention')
          assert.equal(attrs.definitionId, 'definition:characters')
          assert.equal(attrs.entryId, 'entry:aster')
          assert.equal(attrs.id, null)
          assert.equal(attrs.entityType, null)
          assert.equal(attrs.label, 'Aster')
          assert.equal(attrs.raw, 'Characters/Aster|Aster')
          return transaction
        }
        const transaction = { setNodeMarkup }
        return transaction
      },
    },
    dispatch: () => { dispatched = true },
  } as never, mentionAtPosition, {
    definitionId: 'definition:characters',
    entryId: 'entry:aster',
  })
  assert.equal(dispatched, true)

  console.log('rich-link bridge check: passed (24 assertions)')
}

main()
