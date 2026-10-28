import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { EMBED_NODE } from '@/lib/app-frame'
import { insertBlockAtCaret } from './block-insertion'
import { EMBED_DEFAULT_HEIGHT, EmbedView, clampEmbedHeight } from './embed-view'

/**
 * A page embedded in a document, shown as its own block (see embed-view.tsx). `pageId` points at a stored page
 * (HTML or link); the document keeps no copy of it. `title` is a snapshot used only where the live page can't be
 * looked up (HTML export, copy to other apps); `height` is what the writer dragged the block to.
 */
export const EmbedNode = Node.create({
  name: EMBED_NODE,
  group: 'block',
  atom: true,
  selectable: true,
  // Moving goes through the block handle; dragging from inside the frame area would fight with the embedded page.
  draggable: false,

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: element => element.getAttribute('data-page-id'),
        renderHTML: attributes => ({ 'data-page-id': attributes.pageId }),
      },
      title: {
        default: '',
        parseHTML: element => element.getAttribute('data-title') ?? '',
        renderHTML: attributes => ({ 'data-title': attributes.title }),
      },
      height: {
        default: EMBED_DEFAULT_HEIGHT,
        parseHTML: element => clampEmbedHeight(element.getAttribute('data-height')),
        renderHTML: attributes => ({ 'data-height': attributes.height }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="html-embed"]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'html-embed', class: 'embed-static' }), `🧩 ${node.attrs.title || 'Embedded page'}`]
  },

  renderText({ node }) {
    return `🧩 ${node.attrs.title || 'Embedded page'}`
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbedView)
  },
})

/** Inserts an embed block at the caret (see insertBlockAtCaret). Returns null when the schema has no embeds. */
export const insertEmbed = (state: EditorState, attrs: { pageId: string; title: string }): Transaction | null => insertBlockAtCaret(state, EMBED_NODE, attrs)
