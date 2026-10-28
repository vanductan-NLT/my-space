import { db as defaultDb, type WorkspaceDB } from './db'

// Persistence for the little database each embedded page keeps through the `claude.use('db')` stand-in.

const now = () => new Date().toISOString()

/** Every saved document of a page, for the frame to load at start. */
export async function listPageDocs(pageId: string, database: WorkspaceDB = defaultDb) {
  const rows = await database.pageDocs.where('pageId').equals(pageId).toArray()
  return rows.map(r => ({ path: r.path, data: r.data }))
}

/** Saves one document and marks the page as recently used (which also makes a backup see newer data). */
export async function putPageDoc(pageId: string, path: string, data: Record<string, unknown>, database: WorkspaceDB = defaultDb) {
  await database.transaction('rw', [database.pageDocs, database.pages], async () => {
    await database.pageDocs.put({ pageId, path, data })
    await database.pages.update(pageId, { updatedAt: now() })
  })
}

export async function deletePageDoc(pageId: string, path: string, database: WorkspaceDB = defaultDb) {
  await database.transaction('rw', [database.pageDocs, database.pages], async () => {
    await database.pageDocs.delete([pageId, path])
    await database.pages.update(pageId, { updatedAt: now() })
  })
}

/** Deletes a page together with all of its documents. */
export async function deletePage(pageId: string, database: WorkspaceDB = defaultDb) {
  await database.transaction('rw', [database.pageDocs, database.pages], async () => {
    await database.pageDocs.where('pageId').equals(pageId).delete()
    await database.pages.delete(pageId)
  })
}

/**
 * Removes pages no document embeds any more (the block was deleted, or its document was deleted for good), together
 * with their data. A page touched since `olderThan` is kept, so a block that was just removed can still be undone and
 * a page being used in another tab is never taken away. Returns how many pages were removed.
 */
export async function pruneUnusedPages(embedded: ReadonlySet<string>, olderThan: Date, database: WorkspaceDB = defaultDb) {
  const stale = (await database.pages.where('updatedAt').below(olderThan.toISOString()).primaryKeys()).filter(id => !embedded.has(id))
  for (const id of stale) await deletePage(id, database)
  return stale.length
}
