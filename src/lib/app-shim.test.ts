import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installClaudeShim } from './app-shim'

// The stand-in for window.claude that lets a saved Claude artifact run inside My Space.

type Doc = { id: string; exists: boolean; data: () => Record<string, unknown> | undefined }
type Snapshot = { docs: Doc[]; size: number; empty: boolean; docChanges: () => Array<{ type: string; doc: Doc; oldIndex: number; newIndex: number }> }
// Loose on purpose: the shim hands back plain objects whose exact types belong to Claude's API.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { doc: (p: string) => any; collection: (p: string) => any }

function start() {
  const posted: Array<Record<string, unknown>> = []
  let handler: (m: unknown) => void = () => {}
  const claude = installClaudeShim({ pageId: 'p1', post: m => posted.push(m as Record<string, unknown>), listen: h => (handler = h) })
  const load = (docs: Array<{ path: string; data: Record<string, unknown> }> = []) => handler({ src: 'my-space', type: 'loaded', docs })
  const open = async (docs?: Array<{ path: string; data: Record<string, unknown> }>) => {
    load(docs)
    return (await claude.use('db')) as Db
  }
  return { claude, posted, load, open }
}
const flush = () => new Promise<void>(resolve => queueMicrotask(resolve))
const names = (s: Snapshot) => s.docs.map(d => d.id)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('availability', () => {
  it('asks the host for the saved documents and waits for the answer', async () => {
    const { claude, posted, open } = start()
    expect(posted).toEqual([{ src: 'my-space-app', type: 'load', pageId: 'p1' }])
    let resolved = false
    void claude.use('db').then(() => (resolved = true))
    await flush()
    expect(resolved).toBe(false)
    expect(await open()).toBeTruthy()
  })

  it('gives db only: every other capability resolves null, like a viewer without it', async () => {
    const { claude, open } = start()
    await open()
    for (const name of ['user', 'room', 'sample', 'mcp', 'nothing']) expect(await claude.use(name)).toBeNull()
  })

  it('resolves null when the host never answers (the page opened on its own)', async () => {
    const { claude } = start()
    const pending = claude.use('db')
    await vi.advanceTimersByTimeAsync(5000)
    expect(await pending).toBeNull()
  })
})

describe('documents', () => {
  it('sets, reads, merges, updates and deletes, telling the host about every write', async () => {
    const { posted, open } = start()
    const db = await open()
    const ref = db.doc('tasks/t1')
    expect((await ref.get()).exists).toBe(false)
    await ref.set({ title: 'Mua sữa', meta: { a: 1, b: 2 }, tags: ['x'] })
    expect((await ref.get()).data()).toEqual({ title: 'Mua sữa', meta: { a: 1, b: 2 }, tags: ['x'] })
    await ref.update({ meta: { b: 3 }, tags: ['y', 'z'] })
    expect((await ref.get()).data()).toEqual({ title: 'Mua sữa', meta: { a: 1, b: 3 }, tags: ['y', 'z'] }) // nested merge, arrays replace
    await ref.delete()
    expect((await ref.get()).exists).toBe(false)
    await ref.delete() // idempotent
    const writes = posted.filter(m => m.type !== 'load')
    expect(writes.map(m => m.type)).toEqual(['put', 'put', 'del'])
    expect(writes[0]).toMatchObject({ pageId: 'p1', path: 'tasks/t1', data: { title: 'Mua sữa' } })
  })

  it('rejects an update of a missing document and bodies that are not plain objects', async () => {
    const db = await start().open()
    await expect(db.doc('tasks/none').update({ a: 1 })).rejects.toMatchObject({ code: 'invalid_argument' })
    await expect(db.doc('tasks/t').set([1, 2])).rejects.toMatchObject({ code: 'invalid_argument' })
    await expect(db.doc('tasks/t').set('x')).rejects.toMatchObject({ code: 'invalid_argument' })
    await expect(db.doc('tasks/t').set({ big: 'x'.repeat(270000) })).rejects.toMatchObject({ code: 'invalid_argument' })
  })

  it('loads what the host saved last time', async () => {
    const db = await start().open([{ path: 'tasks/a', data: { title: 'Saved' } }])
    expect((await db.doc('tasks/a').get()).data()).toEqual({ title: 'Saved' })
  })

  it('hands out frozen data and the same object for a document that did not change', async () => {
    const db = await start().open([{ path: 'tasks/a', data: { n: { deep: 1 } } }])
    const one = (await db.doc('tasks/a').get()).data()
    const two = (await db.doc('tasks/a').get()).data()
    expect(one).toBe(two)
    expect(Object.isFrozen(one)).toBe(true)
    expect(Object.isFrozen((one as { n: object }).n)).toBe(true)
    await db.doc('tasks/a').update({ n: { deep: 2 } })
    expect((await db.doc('tasks/a').get()).data()).not.toBe(one)
  })

  it('stores a copy: later changes to the object you passed do not leak in', async () => {
    const db = await start().open()
    const body = { list: [1] }
    await db.doc('x/y').set(body)
    body.list.push(2)
    expect((await db.doc('x/y').get()).data()).toEqual({ list: [1] })
  })

  it('checks the path grammar like the real store', async () => {
    const db = await start().open()
    expect(() => db.doc('tasks')).toThrow(TypeError)
    expect(() => db.collection('tasks/t1')).toThrow(TypeError)
    expect(() => db.doc('tasks/bad id')).toThrow(TypeError)
    expect(() => db.doc('tasks/..')).toThrow(TypeError)
    expect(() => db.doc('')).toThrow(TypeError)
    expect(db.doc('boards/b1/columns/c2').path).toBe('boards/b1/columns/c2')
    expect(db.doc('boards/b1').collection('columns').path).toBe('boards/b1/columns')
  })

  it('adds a document under a fresh id', async () => {
    const db = await start().open()
    const a = await db.collection('notes').add({ t: 1 })
    const b = await db.collection('notes').add({ t: 2 })
    expect(a.id).not.toBe(b.id)
    expect(a.path).toBe('notes/' + a.id)
    expect((await a.get()).data()).toEqual({ t: 1 })
    expect((await db.collection('notes').get()).size).toBe(2)
  })

  it('acquire always grants the lease and merges its data', async () => {
    const db = await start().open()
    const res = await db.doc('locks/l1').acquire({ holder: 'me', ttlMs: 5000, data: { owner: 'me' } })
    expect(res).toMatchObject({ acquired: true, holder: 'me' })
    expect((await db.doc('locks/l1').get()).data()).toEqual({ owner: 'me' })
  })
})

describe('queries', () => {
  const seed = [
    { path: 'tasks/a', data: { title: 'A', n: 3, tags: ['x', 'y'], bucket: 'today' } },
    { path: 'tasks/b', data: { title: 'B', n: 1, tags: ['y'], bucket: 'todo' } },
    { path: 'tasks/c', data: { title: 'C', tags: [], bucket: 'todo' } },
    { path: 'tasks/d', data: { title: 'D', n: 2, bucket: 'idea' } },
    { path: 'tasks/a/notes/n1', data: { title: 'nested' } },
    { path: 'other/z', data: { title: 'Z' } },
  ]

  it('lists one collection by id, leaving out nested documents and other collections', async () => {
    const db = await start().open(seed)
    expect(names(await db.collection('tasks').get())).toEqual(['a', 'b', 'c', 'd'])
    expect(names(await db.collection('tasks/a/notes').get())).toEqual(['n1'])
  })

  it('filters with every operator', async () => {
    const col = (await start().open(seed)).collection('tasks')
    const ids = async (q: { get: () => Promise<Snapshot> }) => names(await q.get())
    expect(await ids(col.where('bucket', '==', 'todo'))).toEqual(['b', 'c'])
    expect(await ids(col.where('bucket', '!=', 'todo'))).toEqual(['a', 'd'])
    expect(await ids(col.where('n', '>', 1))).toEqual(['a', 'd'])
    expect(await ids(col.where('n', '>=', 2))).toEqual(['a', 'd'])
    expect(await ids(col.where('n', '<', 3))).toEqual(['b', 'd'])
    expect(await ids(col.where('n', '<=', 1))).toEqual(['b'])
    expect(await ids(col.where('bucket', 'in', ['today', 'idea']))).toEqual(['a', 'd'])
    expect(await ids(col.where('bucket', 'not-in', ['today', 'idea']))).toEqual(['b', 'c'])
    expect(await ids(col.where('tags', 'array-contains', 'y'))).toEqual(['a', 'b'])
    expect(await ids(col.where('bucket', '==', 'todo').where('n', '>=', 1))).toEqual(['b'])
  })

  it('orders, puts documents missing the field last, and limits', async () => {
    const col = (await start().open(seed)).collection('tasks')
    expect(names(await col.orderBy('n').get())).toEqual(['b', 'd', 'a', 'c'])
    expect(names(await col.orderBy('n', 'desc').get())).toEqual(['a', 'd', 'b', 'c'])
    expect(names(await col.orderBy('n').limit(2).get())).toEqual(['b', 'd'])
    expect(() => col.limit(0)).toThrow(TypeError)
    expect(() => col.limit(1001)).toThrow(TypeError)
  })
})

describe('live snapshots', () => {
  it('delivers the collection, then every change, with docChanges', async () => {
    const db = await start().open([{ path: 'tasks/a', data: { n: 1 } }])
    const seen: Snapshot[] = []
    const stop = db.collection('tasks').onSnapshot((s: Snapshot) => seen.push(s))
    await flush()
    expect(seen).toHaveLength(1)
    expect(seen[0].docChanges().map(c => [c.type, c.doc.id])).toEqual([['added', 'a']])

    await db.doc('tasks/b').set({ n: 2 })
    expect(seen).toHaveLength(2)
    expect(names(seen[1])).toEqual(['a', 'b'])
    expect(seen[1].docChanges().map(c => [c.type, c.doc.id, c.oldIndex, c.newIndex])).toEqual([['added', 'b', -1, 1]])

    await db.doc('tasks/a').update({ n: 5 })
    expect(seen[2].docChanges().map(c => [c.type, c.doc.id])).toEqual([['modified', 'a']])

    await db.doc('tasks/a').delete()
    const removed = seen[3].docChanges()[0]
    expect(removed).toMatchObject({ type: 'removed', oldIndex: 0, newIndex: -1 })
    expect(removed.doc.data()).toEqual({ n: 5 }) // the removal still carries the last body

    stop()
    await db.doc('tasks/c').set({ n: 9 })
    expect(seen).toHaveLength(4) // nothing after unsubscribe
  })

  it('stays quiet for writes that do not touch the query', async () => {
    const db = await start().open()
    const seen: Snapshot[] = []
    db.collection('tasks').where('done', '==', true).onSnapshot((s: Snapshot) => seen.push(s))
    await flush()
    expect(seen).toHaveLength(1)
    expect(seen[0].empty).toBe(true)
    await db.doc('tasks/a').set({ done: false })
    await db.doc('other/z').set({ done: true })
    expect(seen).toHaveLength(1)
    await db.doc('tasks/a').update({ done: true })
    expect(seen).toHaveLength(2)
    expect(names(seen[1])).toEqual(['a'])
  })

  it('a document that did not change keeps the same data object between deliveries', async () => {
    const db = await start().open([{ path: 'tasks/a', data: { n: 1 } }])
    const seen: Snapshot[] = []
    db.collection('tasks').onSnapshot((s: Snapshot) => seen.push(s))
    await flush()
    await db.doc('tasks/b').set({ n: 2 })
    expect(seen[1].docs[0].data()).toBe(seen[0].docs[0].data())
  })

  it('a single document snapshot fires first with the current state, then on change only', async () => {
    const db = await start().open()
    const seen: Doc[] = []
    const stop = db.doc('settings/theme').onSnapshot((s: Doc) => seen.push(s))
    await flush()
    expect(seen.map(s => s.exists)).toEqual([false])
    await db.doc('settings/theme').set({ mode: 'dark' })
    await db.doc('settings/other').set({ mode: 'x' })
    expect(seen.map(s => s.exists)).toEqual([false, true])
    expect(seen[1].data()).toEqual({ mode: 'dark' })
    stop()
  })

  it('updates open subscriptions with the documents that arrive in the host answer', async () => {
    const { claude, load } = start()
    const pending = claude.use('db') as Promise<Db>
    load([{ path: 'tasks/a', data: { n: 1 } }])
    const db = await pending
    const seen: Snapshot[] = []
    db.collection('tasks').onSnapshot((s: Snapshot) => seen.push(s))
    await flush()
    expect(names(seen[0])).toEqual(['a'])
  })
})

describe('the Việc của Tân page, written against the same calls', () => {
  it('creates, completes, moves and deletes tasks the way that page does', async () => {
    const db = await start().open()
    const col = db.collection('tasks')
    const latest: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }[] = []
    col.onSnapshot((snap: (typeof latest)[number]) => latest.push(snap), () => {})
    await flush()
    await col.doc('t-1').set({ title: 'Up data lên Drive', bucket: 'todo', status: 'open', createdAt: '2026-10-28T00:00:00Z' })
    await col.doc('t-1').update({ bucket: 'today' })
    await col.doc('t-1').update({ status: 'done', doneAt: '2026-10-28' })
    const tasks = latest[latest.length - 1].docs.map(d => Object.assign({}, d.data(), { id: d.id }))
    expect(tasks).toEqual([{ id: 't-1', title: 'Up data lên Drive', bucket: 'today', status: 'done', doneAt: '2026-10-28', createdAt: '2026-10-28T00:00:00Z' }])
    await col.doc('t-1').delete()
    expect(latest[latest.length - 1].docs).toHaveLength(0)
  })
})
