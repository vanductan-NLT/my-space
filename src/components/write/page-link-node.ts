import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer, type JSONContent } from '@tiptap/react'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { insertBlockAtCaret } from './block-insertion'
import { PageLinkView } from './page-link-view'

/**
 * Notion-style link to another page, shown as its own block. `pageId` points
 * at the page; `title` is a snapshot used only where the live title can't be
 * looked up (HTML export, copy to other apps). In the editor the block always
 * shows the page's current icon and title (see page-link-view.tsx).
 */
export const PageLinkNode = Node.create({
  name: 'pageLink',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: element => element.getAttribute('data-page-id'),
        renderHTML: attributes => ({ 'data-page-id': attributes.pageId }),
      },
      title: {
        default: '',
        parseHTML: element => element.getAttribute('data-title') ?? element.textContent ?? '',
        renderHTML: attributes => ({ 'data-title': attributes.title }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="page-link"]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'page-link', class: 'page-link-block' }),
      ['a', { href: `#page-${node.attrs.pageId ?? ''}` }, `📄 ${node.attrs.title || 'Untitled'}`],
    ]
  },

  renderText({ node }) {
    return `📄 ${node.attrs.title || 'Untitled'}`
  },

  addNodeView() {
    return ReactNodeViewRenderer(PageLinkView)
  },
})

/** Inserts a page link at the caret (see insertBlockAtCaret). Returns null when the schema has no page links. */
export const insertPageLink = (state: EditorState, attrs: { pageId: string; title: string }): Transaction | null => insertBlockAtCaret(state, 'pageLink', attrs)

/** Copy of a document where every page link carries the linked page's current title. */
export function withLivePageLinkTitles(doc: JSONContent, titleFor: (pageId: string) => string | undefined): JSONContent {
  const walk = (node: JSONContent): JSONContent => {
    if (node.type === 'pageLink') {
      const title = titleFor(node.attrs?.pageId ?? '')
      return title === undefined ? node : { ...node, attrs: { ...node.attrs, title } }
    }
    return node.content ? { ...node, content: node.content.map(walk) } : node
  }
  return walk(doc)
}
