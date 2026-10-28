import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { pageTitleFromHtml } from '@/lib/app-frame'
import { db, isQuotaError } from '@/lib/db'
import { getLang, translate } from '@/lib/i18n'
import { newHtmlPage, newLinkPage, type LocalPage } from '@/lib/models'
import { readHtmlFile, type NewPage } from '../embed/add-page-dialog'
import { insertEmbed } from './embed-node'

export type Notify = (notice: { text: string; error?: boolean }) => void

const tr = (key: string, vars?: Record<string, string | number>) => translate(key, vars, getLang())

/** An .html file, by name or by type, as dropped from the file manager. */
export const isHtmlFile = (file: File) => /\.html?$/i.test(file.name) || file.type === 'text/html'

/** Stores the page, then puts a block for it at the caret. Says so when the browser cannot store it. */
export async function embedNewPage(view: EditorView, input: NewPage, notify: Notify): Promise<boolean> {
  const page: LocalPage = input.kind === 'html' ? newHtmlPage(input.title, input.html) : newLinkPage(input.title, input.url)
  try {
    await db.pages.add(page)
  } catch (error) {
    notify({ text: isQuotaError(error) ? tr('Browser storage is full. Download this page’s HTML before leaving.') : tr('This change could not be saved.'), error: true })
    return false
  }
  const insert = insertEmbed(view.state, { pageId: page.id, title: page.title })
  if (insert) view.dispatch(insert)
  view.focus()
  return true
}

/** .html files dropped on the editor: one embed per file, starting where they were dropped. */
export async function embedHtmlFiles(view: EditorView, files: File[], at: number | undefined, notify: Notify) {
  if (at !== undefined && at <= view.state.doc.content.size) {
    view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(at))))
  }
  for (const file of files) {
    const read = await readHtmlFile(file)
    if ('error' in read) {
      const why = read.error === 'large' ? tr('That is too large (over 5 MB). A page this big is probably not what you meant.') : tr('That does not look like an HTML file.')
      notify({ text: `${file.name}: ${why}`, error: true })
      continue
    }
    const title = pageTitleFromHtml(read.html) || file.name.replace(/\.html?$/i, '')
    if (!(await embedNewPage(view, { kind: 'html', title, html: read.html }, notify))) break
  }
}
