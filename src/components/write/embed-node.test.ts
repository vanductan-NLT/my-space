import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { writeExtensions } from './editor-extensions'
import { insertEmbed } from './embed-node'
import { EMBED_DEFAULT_HEIGHT, EMBED_MAX_HEIGHT, EMBED_MIN_HEIGHT, clampEmbedHeight } from './embed-view'
import { isHtmlFile } from './embed-insertion'
import { toMarkdown } from '@/lib/markdown'

const schema = getSchema(writeExtensions)
const p = (text?: string) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined })
const stateOf = (content: unknown[], caret: number) => {
  const doc = schema.nodeFromJSON({ type: 'doc', content })
  return EditorState.create({ doc, selection: TextSelection.create(doc, caret) })
}
const types = (state: EditorState) => state.doc.content.content.map(n => n.type.name)

describe('inserting an embed', () => {
  it('replaces an empty line and leaves a paragraph to keep writing in', () => {
    const state = stateOf([p('Intro'), p()], 8)
    const next = state.apply(insertEmbed(state, { pageId: 'page-1', title: 'Việc của Tân' })!)
    expect(types(next)).toEqual(['paragraph', 'htmlEmbed', 'paragraph'])
    expect(next.doc.child(1).attrs).toMatchObject({ pageId: 'page-1', title: 'Việc của Tân', height: EMBED_DEFAULT_HEIGHT })
    expect(next.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('goes after the current block when the line has text', () => {
    const state = stateOf([p('Intro'), p('Outro')], 3)
    const next = state.apply(insertEmbed(state, { pageId: 'x', title: 'X' })!)
    expect(types(next)).toEqual(['paragraph', 'htmlEmbed', 'paragraph'])
    expect(next.doc.child(0).textContent).toBe('Intro')
    expect(next.doc.child(2).textContent).toBe('Outro')
  })
})

describe('an embed in a saved document', () => {
  it('serializes to HTML carrying the page id, title and height', () => {
    const type = schema.nodes.htmlEmbed
    const [tag, attrs, text] = type.spec.toDOM!(type.create({ pageId: 'a', title: 'Plan', height: 600 })) as [string, Record<string, string>, string]
    expect(tag).toBe('div')
    expect(attrs).toMatchObject({ 'data-type': 'html-embed', 'data-page-id': 'a', 'data-title': 'Plan', 'data-height': 600 })
    expect(text).toBe('🧩 Plan')
    expect(type.spec.parseDOM?.[0].tag).toBe('div[data-type="html-embed"]')
  })

  it('writes readable Markdown', () => {
    const doc = { type: 'doc', content: [{ type: 'htmlEmbed', attrs: { pageId: 'a', title: 'Plan', height: 480 } }, p('after')] }
    expect(toMarkdown(doc)).toBe('🧩 Plan\n\nafter\n')
    expect(toMarkdown({ type: 'doc', content: [{ type: 'htmlEmbed', attrs: { pageId: 'a' } }] })).toBe('🧩 Embedded page\n')
  })
})

describe('embed height', () => {
  it('stays within the limits and falls back to the default for anything unusable', () => {
    expect(clampEmbedHeight(600)).toBe(600)
    expect(clampEmbedHeight(10)).toBe(EMBED_MIN_HEIGHT)
    expect(clampEmbedHeight(99999)).toBe(EMBED_MAX_HEIGHT)
    expect(clampEmbedHeight('720')).toBe(720)
    for (const bad of [null, undefined, 'abc', NaN, 0, -5]) expect(clampEmbedHeight(bad)).toBe(EMBED_DEFAULT_HEIGHT)
  })
})

describe('dropped files', () => {
  it('recognises an html file by name or by type', () => {
    expect(isHtmlFile(new File(['x'], 'page.HTML'))).toBe(true)
    expect(isHtmlFile(new File(['x'], 'page.htm'))).toBe(true)
    expect(isHtmlFile(new File(['x'], 'blob', { type: 'text/html' }))).toBe(true)
    expect(isHtmlFile(new File(['x'], 'photo.png', { type: 'image/png' }))).toBe(false)
  })
})
