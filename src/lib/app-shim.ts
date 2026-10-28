// A stand-in for the `window.claude` runtime that Claude artifacts expect, so an artifact's HTML saved from
// claude.ai also runs inside My Space. Only the `db` capability exists (a small Firestore-style document store);
// `claude.use()` resolves `null` for everything else, which pages already have to handle.
//
// This function is stringified and injected into the sandboxed frame (see app-frame.ts), so it must stay
// self-contained: plain JavaScript only, no imports, no outside references, no helpers a compiler might add.
// The frame holds the whole database in memory (reads and live snapshots are instant) and tells the host window
// about every write, which saves it in IndexedDB; on start it asks the host for the saved documents.

export type ShimEnv = {
  pageId: string
  /** Send a message to the host window. */
  post: (message: unknown) => void
  /** Receive messages from the host window. */
  listen: (handler: (message: unknown) => void) => void
}

type Json = Record<string, unknown>
type Snap = { id: string; exists: boolean; data: () => Json | undefined; metadata: { fromCache: boolean; hasPendingWrites: boolean } }

export function installClaudeShim(env: ShimEnv) {
  const docs: Record<string, Json> = {}
  const watchers: Array<() => void> = []
  const MAX_BYTES = 262144

  const fail = (code: string, message: string) => Promise.reject({ code, message })
  const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

  function checkPath(path: unknown, wantDoc: boolean) {
    if (typeof path !== 'string' || !path) throw new TypeError('path must be a non-empty string')
    const segs = path.split('/')
    if (path.length > 1000 || segs.length > 16) throw new TypeError('path is too long')
    for (const s of segs) {
      if (!/^[A-Za-z0-9_\-.~:@+]+$/.test(s) || s === '.' || s === '..' || s.length > 200) throw new TypeError('bad path segment "' + s + '"')
    }
    if ((segs.length % 2 === 0) !== wantDoc) {
      throw new TypeError(wantDoc ? 'a document path needs an even number of segments' : 'a collection path needs an odd number of segments')
    }
  }

  function clone(v: unknown): unknown {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v))
  }

  function deepFreeze<T>(v: T): T {
    if (v && typeof v === 'object') {
      Object.keys(v as object).forEach((k) => deepFreeze((v as Record<string, unknown>)[k]))
      Object.freeze(v)
    }
    return v
  }

  /** Merge like the real `update`: nested objects merge, anything else (arrays too) replaces the field. */
  function merge(base: Json, patch: Json): Json {
    const out: Json = {}
    Object.keys(base).forEach((k) => (out[k] = base[k]))
    Object.keys(patch).forEach((k) => {
      const next = patch[k]
      const prev = out[k]
      out[k] = isObject(next) && isObject(prev) ? merge(prev, next) : next
    })
    return out
  }

  function notify() {
    watchers.slice().forEach((w) => w())
  }

  // The same frozen object is handed out for a document that did not change, so pages can compare with ===.
  const frozen: Record<string, { source: Json; copy: Json }> = {}
  function frozenData(path: string): Json | undefined {
    const source = docs[path]
    if (!source) return undefined
    const hit = frozen[path]
    if (hit && hit.source === source) return hit.copy
    const copy = deepFreeze(clone(source) as Json)
    frozen[path] = { source, copy }
    return copy
  }

  const lastSegment = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  const meta = () => ({ fromCache: false, hasPendingWrites: false })

  function docSnap(path: string): Snap {
    const data = frozenData(path)
    return { id: lastSegment(path), exists: !!data, data: () => data, metadata: meta() }
  }

  // ---------- writes ----------
  function write(path: string, data: Json | null) {
    if (data === null) {
      delete docs[path]
      env.post({ src: 'my-space-app', type: 'del', pageId: env.pageId, path })
    } else {
      docs[path] = data
      env.post({ src: 'my-space-app', type: 'put', pageId: env.pageId, path, data })
    }
    notify()
  }

  function checkBody(data: unknown) {
    if (!isObject(data)) return 'a document body must be a plain JSON object'
    let size = 0
    try {
      size = JSON.stringify(data).length
    } catch {
      return 'a document body must be JSON-serializable'
    }
    return size > MAX_BYTES ? 'a document body can be at most 256 KiB' : ''
  }

  // ---------- queries ----------
  type Filter = { field: string; op: string; value: unknown }
  type QueryState = { coll: string; filters: Filter[]; order: { field: string; dir: string } | null; max: number }

  function matches(data: Json, f: Filter): boolean {
    const v = data[f.field]
    const x = f.value
    switch (f.op) {
      case '==': return JSON.stringify(v) === JSON.stringify(x)
      case '!=': return JSON.stringify(v) !== JSON.stringify(x)
      case '<': return v !== undefined && (v as number) < (x as number)
      case '<=': return v !== undefined && (v as number) <= (x as number)
      case '>': return v !== undefined && (v as number) > (x as number)
      case '>=': return v !== undefined && (v as number) >= (x as number)
      case 'in': return Array.isArray(x) && x.some((y) => JSON.stringify(y) === JSON.stringify(v))
      case 'not-in': return Array.isArray(x) && !x.some((y) => JSON.stringify(y) === JSON.stringify(v))
      case 'array-contains': return Array.isArray(v) && v.some((y) => JSON.stringify(y) === JSON.stringify(x))
      default: return false
    }
  }

  function run(q: QueryState): string[] {
    const prefix = q.coll + '/'
    let paths = Object.keys(docs).filter((p) => p.indexOf(prefix) === 0 && p.slice(prefix.length).indexOf('/') === -1)
    paths = paths.filter((p) => q.filters.every((f) => matches(docs[p], f)))
    const order = q.order
    paths.sort((a, b) => {
      if (order) {
        const av = docs[a][order.field]
        const bv = docs[b][order.field]
        const aMissing = av === undefined
        const bMissing = bv === undefined
        if (aMissing !== bMissing) return aMissing ? 1 : -1 // documents missing the field sort last
        if (!aMissing && (av as number) !== (bv as number)) {
          const asc = (av as number) < (bv as number) ? -1 : 1
          return order.dir === 'desc' ? -asc : asc
        }
      }
      return a < b ? -1 : a > b ? 1 : 0
    })
    return paths.slice(0, q.max)
  }

  function querySnap(paths: string[], previous: string[], previousData: Record<string, Json>) {
    const snaps = paths.map(docSnap)
    return {
      docs: snaps,
      size: snaps.length,
      empty: snaps.length === 0,
      metadata: meta(),
      docChanges() {
        const changes: Array<{ type: string; doc: Snap; oldIndex: number; newIndex: number }> = []
        paths.forEach((p, i) => {
          const old = previous.indexOf(p)
          if (old === -1) changes.push({ type: 'added', doc: snaps[i], oldIndex: -1, newIndex: i })
          else if (previousData[p] !== docs[p]) changes.push({ type: 'modified', doc: snaps[i], oldIndex: old, newIndex: i })
        })
        previous.forEach((p, i) => {
          if (paths.indexOf(p) === -1) {
            const data = previousData[p]
            const gone: Snap = { id: lastSegment(p), exists: true, data: () => data, metadata: meta() }
            changes.push({ type: 'removed', doc: gone, oldIndex: i, newIndex: -1 })
          }
        })
        return changes
      },
    }
  }

  function makeQuery(state: QueryState): Record<string, unknown> {
    const next = (patch: Partial<QueryState>) => makeQuery(Object.assign({}, state, patch))
    return {
      where(field: string, op: string, value: unknown) {
        if (state.filters.length >= 10) throw new TypeError('at most 10 filters')
        return next({ filters: state.filters.concat([{ field, op, value }]) })
      },
      orderBy(field: string, dir?: string) {
        return next({ order: { field, dir: dir === 'desc' ? 'desc' : 'asc' } })
      },
      limit(n: number) {
        if (!(n >= 1 && n <= 1000)) throw new TypeError('limit must be between 1 and 1000')
        return next({ max: n })
      },
      get() {
        return ready.then(() => querySnap(run(state), [], {}))
      },
      onSnapshot(cb: (s: unknown) => void, errCb?: (e: unknown) => void) {
        void errCb // this local store never fails the way the hosted one can
        let previous: string[] = []
        let previousData: Record<string, Json> = {}
        let first = true
        let active = true
        const deliver = () => {
          if (!active) return
          const paths = run(state)
          // Deliver on the first call, then only when the matched set or one of its documents changed.
          const changed = first || paths.length !== previous.length || paths.some((p, i) => previous[i] !== p || previousData[p] !== docs[p])
          if (!changed) return
          const snap = querySnap(paths, previous, previousData)
          first = false
          previous = paths
          previousData = {}
          paths.forEach((p) => (previousData[p] = docs[p]))
          cb(snap)
        }
        watchers.push(deliver)
        ready.then(deliver)
        return () => {
          active = false
          const i = watchers.indexOf(deliver)
          if (i !== -1) watchers.splice(i, 1)
        }
      },
    }
  }

  // ---------- references ----------
  let counter = 0
  const newId = () => 'd' + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 7)

  function docRef(path: string): Record<string, unknown> {
    checkPath(path, true)
    return {
      id: lastSegment(path),
      path,
      get() {
        return ready.then(() => docSnap(path))
      },
      set(data: unknown) {
        const bad = checkBody(data)
        if (bad) return fail('invalid_argument', bad)
        write(path, clone(data) as Json)
        return Promise.resolve()
      },
      update(data: unknown) {
        const bad = checkBody(data)
        if (bad) return fail('invalid_argument', bad)
        if (!docs[path]) return fail('invalid_argument', 'update needs the document to exist')
        write(path, merge(docs[path], clone(data) as Json))
        return Promise.resolve()
      },
      delete() {
        if (docs[path]) write(path, null)
        return Promise.resolve()
      },
      acquire(options: { holder?: string; ttlMs?: number; data?: Json }) {
        const ttl = Math.min(600000, Math.max(1000, (options && options.ttlMs) || 30000))
        if (options && isObject(options.data)) write(path, merge(docs[path] || {}, clone(options.data) as Json))
        return Promise.resolve({ acquired: true, expiresAt: new Date(Date.now() + ttl).toISOString(), holder: options && options.holder })
      },
      onSnapshot(cb: (s: unknown) => void) {
        let last: Json | undefined
        let first = true
        let active = true
        const deliver = () => {
          if (!active) return
          const current = docs[path]
          if (!first && current === last) return
          first = false
          last = current
          cb(docSnap(path))
        }
        watchers.push(deliver)
        ready.then(deliver)
        return () => {
          active = false
          const i = watchers.indexOf(deliver)
          if (i !== -1) watchers.splice(i, 1)
        }
      },
      collection(sub: string) {
        return collectionRef(path + '/' + sub)
      },
    }
  }

  function collectionRef(path: string): Record<string, unknown> {
    checkPath(path, false)
    const base = makeQuery({ coll: path, filters: [], order: null, max: 1000 })
    return Object.assign({}, base, {
      path,
      doc(id?: string) {
        return docRef(path + '/' + (id === undefined ? newId() : id))
      },
      add(data: unknown) {
        const ref = docRef(path + '/' + newId())
        return (ref.set as (d: unknown) => Promise<void>)(data).then(() => ref)
      },
    })
  }

  const db = {
    doc: (path: string) => docRef(path),
    collection: (path: string) => collectionRef(path),
  }

  // ---------- loading from the host ----------
  let finish: (ok: boolean) => void = () => {}
  const ready: Promise<boolean> = new Promise((resolve) => {
    finish = resolve
  })
  env.listen((message) => {
    const m = message as { src?: string; type?: string; docs?: Array<{ path: string; data: Json }> }
    if (!m || m.src !== 'my-space' || m.type !== 'loaded' || !Array.isArray(m.docs)) return
    m.docs.forEach((d) => {
      if (d && typeof d.path === 'string' && isObject(d.data)) docs[d.path] = d.data
    })
    finish(true)
    notify()
  })
  env.post({ src: 'my-space-app', type: 'load', pageId: env.pageId })
  // No answer from the host (the page was opened on its own): behave like a viewer that cannot run db.
  setTimeout(() => finish(false), 5000)

  return {
    use(name: string): Promise<unknown> {
      return ready.then((ok) => (ok && name === 'db' ? db : null))
    },
  }
}
