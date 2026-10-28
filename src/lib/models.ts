import type { JSONContent } from '@tiptap/react'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'
/**
 * `font`: page font id (see components/write/fonts.ts); absent = default.
 * `icon`: emoji shown before the title. `fullWidth`: page uses the whole editor width.
 * `deletedAt`: set while the document sits in Trash; absent = live document.
 * `parentId`: the page this page is nested inside; absent = top-level page. Not
 * indexed: the whole list is in memory, so the tree is built there (lib/page-tree.ts).
 */
export type LocalDocument = { id:string; title:string; icon?:string; content:JSONContent; font?:string; createdAt:string; updatedAt:string; version:1; folderId?:string; isPinned?:boolean; fullWidth?:boolean; deletedAt?:string; parentId?:string }
export type LocalBoard = { id:string; title:string; snapshot:unknown; preview?:string; createdAt:string; updatedAt:string; version:1 }
export type LocalFolder = { id:string; title:string; icon?:string; color?:string; createdAt:string; updatedAt:string; version:1 }
/**
 * A page embedded in documents: either your own HTML (`html`, run in a sandbox) or a link to a site that allows being
 * framed (`url`). The data an HTML page keeps through the `claude.use('db')` shim lives in `LocalPageDoc`.
 */
export type LocalPage = { id:string; title:string; kind:'html'|'link'; html?:string; url?:string; createdAt:string; updatedAt:string; version:1 }
/** One JSON document of an embedded page's local database, at a slash-separated `path` such as `tasks/t1`. */
export type LocalPageDoc = { pageId:string; path:string; data:Record<string,unknown> }
export type Backup = { format:'my-space-backup'; version:1; exportedAt:string; documents:LocalDocument[]; boards:LocalBoard[]; folders?:LocalFolder[]; pages?:LocalPage[]; pageDocs?:LocalPageDoc[] }
export const EMPTY_CONTENT: JSONContent = { type:'doc', content:[{ type:'paragraph' }] }
export const newDocument = (title='Untitled document', icon?:string):LocalDocument => { const now=new Date().toISOString(); return { id:crypto.randomUUID(),title,icon,content:EMPTY_CONTENT,createdAt:now,updatedAt:now,version:1 } }
export const newBoard = (title='Untitled board'):LocalBoard => { const now=new Date().toISOString(); return { id:crypto.randomUUID(),title,snapshot:null,createdAt:now,updatedAt:now,version:1 } }
export const newHtmlPage = (title:string, html:string):LocalPage => { const now=new Date().toISOString(); return { id:crypto.randomUUID(),title,kind:'html',html,createdAt:now,updatedAt:now,version:1 } }
export const newLinkPage = (title:string, url:string):LocalPage => { const now=new Date().toISOString(); return { id:crypto.randomUUID(),title,kind:'link',url,createdAt:now,updatedAt:now,version:1 } }
export const newFolder =(title='New folder', icon?:string, color?:string):LocalFolder => { const now=new Date().toISOString(); return { id:crypto.randomUUID(),title,icon,color,createdAt:now,updatedAt:now,version:1 } }
