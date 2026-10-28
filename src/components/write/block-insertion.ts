import { Selection, type EditorState, type Transaction } from '@tiptap/pm/state'

/**
 * Inserts an atom block (page link, embed…) at the caret. An empty line is replaced by the block (as Notion does);
 * otherwise the block goes after the current top-level block. An empty paragraph follows when the block would be
 * the last one, so writing can go on below it. Returns null when the schema has no node of that name.
 */
export function insertBlockAtCaret(state: EditorState, nodeName: string, attrs: Record<string, unknown>): Transaction | null {
  const type = state.schema.nodes[nodeName]
  if (!type) return null
  const { $from } = state.selection
  const block = type.create(attrs)
  const tr = state.tr
  let after: number
  if ($from.depth === 1 && $from.parent.isTextblock && $from.parent.content.size === 0) {
    const from = $from.before(1)
    tr.replaceWith(from, $from.after(1), block)
    after = from + block.nodeSize
  } else {
    const at = $from.depth >= 1 ? $from.after(1) : $from.pos
    tr.insert(at, block)
    after = at + block.nodeSize
  }
  if (after >= tr.doc.content.size) tr.insert(after, state.schema.nodes.paragraph.create())
  return tr.setSelection(Selection.near(tr.doc.resolve(after), 1)).scrollIntoView()
}
