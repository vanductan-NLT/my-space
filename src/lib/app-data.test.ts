import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deletePage, deletePageDoc, listPageDocs, pruneUnusedPages, putPageDoc } from './app-data'
import { WorkspaceDB, exportBackup, importBackup, parseBackup } from './db'
import { newHtmlPage, newLinkPage, type Backup, type LocalPage } from './models'

let database: WorkspaceDB
beforeEach(() => {
  database = new WorkspaceDB(`test-${crypto.randomUUID()}`)
})
afterEach(async () => database.delete())

const backupOf = (pages: LocalPage[], pageDocs: Backup['pageDocs'] = []): Backup => ({
  format: 'my-space-backup',
  version: 1,
  exportedAt: new Date().toISOString(),
  documents: [],
  boards: [],
  pages,
  pageDocs,
})

describe('a page database', () => {
  it('saves and lists documents per page, replacing by path', async () => {
    const a = newHtmlPage('A', '<p>a</p>')
    const b = newHtmlPage('B', '<p>b</p>')
    await database.pages.bulkPut([a, b])
    await putPageDoc(a.id, 'tasks/t1', { title: 'one' }, database)
    await putPageDoc(a.id, 'tasks/t2', { title: 'two' }, database)
    await putPageDoc(a.id, 'tasks/t1', { title: 'one again' }, database)
    await putPageDoc(b.id, 'tasks/t1', { title: 'other page' }, database)
    const docsA = await listPageDocs(a.id, database)
    expect(docsA.sort((x, y) => x.path.localeCompare(y.path))).toEqual([
      { path: 'tasks/t1', data: { title: 'one again' } },
      { path: 'tasks/t2', data: { title: 'two' } },
    ])
    expect(await listPageDocs(b.id, database)).toEqual([{ path: 'tasks/t1', data: { title: 'other page' } }])
  })

  it('deletes one document, and a page takes all of its documents with it', async () => {
    const a = newHtmlPage('A', '<p>a</p>')
    await database.pages.put(a)
    await putPageDoc(a.id, 'tasks/t1', { x: 1 }, database)
    await putPageDoc(a.id, 'tasks/t2', { x: 2 }, database)
    await deletePageDoc(a.id, 'tasks/t1', database)
    expect((await listPageDocs(a.id, database)).map(d => d.path)).toEqual(['tasks/t2'])
    await deletePage(a.id, database)
    expect(await database.pages.get(a.id)).toBeUndefined()
    expect(await listPageDocs(a.id, database)).toEqual([])
  })

  it('writing data marks the page as recently used, and survives a missing page', async () => {
    const a = { ...newHtmlPage('A', '<p>a</p>'), updatedAt: '2026-01-01T00:00:00.000Z' }
    await database.pages.put(a)
    await putPageDoc(a.id, 'tasks/t1', { x: 1 }, database)
    expect(Date.parse((await database.pages.get(a.id))!.updatedAt)).toBeGreaterThan(Date.parse(a.updatedAt))
    await expect(putPageDoc('gone', 'tasks/t1', { x: 1 }, database)).resolves.toBeUndefined()
  })
})

describe('removing pages nothing embeds', () => {
  const old = '2026-01-01T00:00:00.000Z'
  const cutoff = new Date('2026-10-01T00:00:00.000Z')

  it('removes an unused page and its data once it has been idle past the cutoff', async () => {
    const unused = { ...newHtmlPage('Unused', '<p>u</p>'), updatedAt: old }
    await database.pages.put(unused)
    await database.pageDocs.put({ pageId: unused.id, path: 'tasks/t1', data: { x: 1 } })
    expect(await pruneUnusedPages(new Set(), cutoff, database)).toBe(1)
    expect(await database.pages.get(unused.id)).toBeUndefined()
    expect(await listPageDocs(unused.id, database)).toEqual([])
  })

  it('keeps pages that are embedded, and pages touched after the cutoff', async () => {
    const embedded = { ...newHtmlPage('Embedded', '<p>e</p>'), updatedAt: old }
    const recent = newHtmlPage('Recent', '<p>r</p>')
    await database.pages.bulkPut([embedded, recent])
    expect(await pruneUnusedPages(new Set([embedded.id]), cutoff, database)).toBe(0)
    expect((await database.pages.toArray()).map(p => p.id).sort()).toEqual([embedded.id, recent.id].sort())
  })
})

describe('backup with embedded pages', () => {
  it('exports and restores html pages, link pages and their documents', async () => {
    const html = newHtmlPage('Việc', '<p>x</p>')
    const link = newLinkPage('example.com', 'https://example.com/')
    await database.pages.bulkPut([html, link])
    await putPageDoc(html.id, 'tasks/t1', { title: 'giữ lại' }, database)
    const parsed = parseBackup(JSON.parse(JSON.stringify(await exportBackupFrom(database))))
    const fresh = new WorkspaceDB(`test-${crypto.randomUUID()}`)
    try {
      const result = await importBackup(parsed, fresh)
      expect(result.added).toBe(2)
      expect((await fresh.pages.toArray()).map(p => p.kind).sort()).toEqual(['html', 'link'])
      expect(await listPageDocs(html.id, fresh)).toEqual([{ path: 'tasks/t1', data: { title: 'giữ lại' } }])
    } finally {
      await fresh.delete()
    }
  })

  it('never overwrites a newer local page; the backup version becomes a copy with its own documents', async () => {
    const local = { ...newHtmlPage('Plan', '<p>new</p>'), updatedAt: '2026-10-28T10:00:00.000Z' }
    await database.pages.put(local)
    await putPageDoc(local.id, 'tasks/t1', { from: 'local' }, database)
    await database.pageDocs.put({ pageId: local.id, path: 'tasks/t1', data: { from: 'local' } })
    const older = { ...local, html: '<p>old</p>', updatedAt: '2026-10-01T10:00:00.000Z' }
    const result = await importBackup(backupOf([older], [{ pageId: local.id, path: 'tasks/t1', data: { from: 'backup' } }]), database)
    expect(result.keptAsCopy).toBe(1)
    const pages = await database.pages.toArray()
    expect(pages).toHaveLength(2)
    expect((await database.pages.get(local.id))?.html).toBe('<p>new</p>')
    expect(await listPageDocs(local.id, database)).toEqual([{ path: 'tasks/t1', data: { from: 'local' } }])
    const copy = pages.find(p => p.id !== local.id)!
    expect(copy.title).toBe('Plan (from backup)')
    expect(await listPageDocs(copy.id, database)).toEqual([{ path: 'tasks/t1', data: { from: 'backup' } }])
  })

  it('accepts backups from before embedded pages existed', () => {
    const old = { format: 'my-space-backup', version: 1, exportedAt: 'x', documents: [], boards: [] }
    const parsed = parseBackup(old)
    expect(parsed.pages).toBeUndefined()
  })

  it('rejects damaged pages or page documents', () => {
    const ok = newHtmlPage('A', 'x')
    expect(() => parseBackup(backupOf([{ ...ok, kind: 'zip' } as unknown as LocalPage]))).toThrow(/damaged/)
    expect(() => parseBackup(backupOf([{ ...ok, html: undefined }]))).toThrow(/damaged/)
    expect(() => parseBackup(backupOf([ok], [{ pageId: ok.id, path: 'a/b', data: [] } as unknown as { pageId: string; path: string; data: Record<string, unknown> }]))).toThrow(/damaged/)
    expect(() => parseBackup({ ...backupOf([ok]), pages: 'nope' })).toThrow(/damaged/)
  })
})

// exportBackup() reads the shared database; this reads the test one with the same shape.
async function exportBackupFrom(source: WorkspaceDB): Promise<Backup> {
  void exportBackup
  return {
    format: 'my-space-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    documents: await source.documents.toArray(),
    boards: await source.boards.toArray(),
    folders: await source.folders.toArray(),
    pages: await source.pages.toArray(),
    pageDocs: await source.pageDocs.toArray(),
  }
}
