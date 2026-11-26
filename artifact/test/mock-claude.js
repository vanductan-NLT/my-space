// Giả lập window.claude (db, assets, downloads) để thử artifact trên máy, không cần claude.ai.
// Dữ liệu giả lưu trong localStorage['__mockdb'] nên tải lại trang vẫn còn (giống kho thật).
;(() => {
  const KEY = '__mockdb'
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{}')
    } catch {
      return {}
    }
  }
  let store = load() // path -> data
  const watchers = new Set()
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(store))
    setTimeout(() => watchers.forEach(w => w()), 0)
  }
  const delay = () => new Promise(r => setTimeout(r, 5))
  const snap = (path, data) => ({ id: path.split('/').pop(), exists: data !== undefined, data: () => (data === undefined ? undefined : JSON.parse(JSON.stringify(data))), metadata: { fromCache: false, hasPendingWrites: false } })
  const docRef = path => ({
    id: path.split('/').pop(),
    path,
    async get() {
      await delay()
      return snap(path, store[path])
    },
    async set(data) {
      await delay()
      const size = JSON.stringify(data).length
      if (size > 256 * 1024) throw { code: 'invalid_argument', message: 'document too large ' + size }
      store[path] = JSON.parse(JSON.stringify(data))
      save()
      window.__mockWrites = (window.__mockWrites || 0) + 1
    },
    async update(data) {
      await delay()
      if (!store[path]) throw { code: 'invalid_argument', message: 'missing' }
      store[path] = { ...store[path], ...data }
      save()
    },
    async delete() {
      await delay()
      delete store[path]
      save()
    },
  })
  const query = (coll, filters = [], order = null, lim = 1000) => ({
    where: (f, op, v) => query(coll, [...filters, [f, op, v]], order, lim),
    orderBy: (f, dir = 'asc') => query(coll, filters, [f, dir], lim),
    limit: n => query(coll, filters, order, n),
    async get() {
      await delay()
      const depth = coll.split('/').length + 1
      let docs = Object.entries(store).filter(([p]) => p.startsWith(coll + '/') && p.split('/').length === depth)
      for (const [f, op, v] of filters) {
        docs = docs.filter(([, d]) => {
          const x = d[f]
          return op === '==' ? x === v : op === '>' ? x > v : op === '>=' ? x >= v : op === '<' ? x < v : op === '<=' ? x <= v : op === '!=' ? x !== v : true
        })
      }
      if (order) docs.sort(([, a], [, b]) => (a[order[0]] < b[order[0]] ? -1 : a[order[0]] > b[order[0]] ? 1 : 0) * (order[1] === 'desc' ? -1 : 1))
      else docs.sort(([a], [b]) => (a < b ? -1 : 1))
      docs = docs.slice(0, lim)
      return { docs: docs.map(([p, d]) => snap(p, d)), size: docs.length, empty: !docs.length, metadata: { fromCache: false }, docChanges: () => [] }
    },
    onSnapshot(next, err) {
      const q = query(coll, filters, order, lim)
      const run = () => q.get().then(next, err)
      watchers.add(run)
      run()
      return () => watchers.delete(run)
    },
  })
  const db = Object.freeze({
    doc: docRef,
    collection: path => Object.assign(query(path), { path, doc: id => docRef(`${path}/${id || Math.random().toString(36).slice(2)}`) }),
  })
  const assets = Object.freeze({
    async upload(blob, opts = {}) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
      const buf = new Uint8Array(await blob.arrayBuffer())
      let bin = ''
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
      await window.__putBlob(id, btoa(bin), opts.type || blob.type || 'application/octet-stream')
      return { id, url: '/_blob/' + id, sizeBytes: buf.length, contentType: opts.type || blob.type }
    },
    async delete(id) {
      return { deleted: true }
    },
    async list() {
      return { assets: [], usage: { files: 0, bytes: 0, maxFiles: 1000, maxBytes: 1e9 } }
    },
  })
  const downloads = Object.freeze({
    async save({ filename, data }) {
      const size = typeof data === 'string' ? data.length : data.size ?? data.byteLength
      window.__downloads = [...(window.__downloads || []), { filename, size }]
      if (data instanceof Blob && window.__saveDownload) {
        const buf = new Uint8Array(await data.arrayBuffer())
        let bin = ''
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
        await window.__saveDownload(filename, btoa(bin))
      }
      return { status: 'saved' }
    },
  })
  const caps = { db, assets, downloads }
  window.claude = { use: name => new Promise(r => setTimeout(() => r(caps[name] ?? null), 30)) }
})()
