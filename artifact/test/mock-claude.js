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
  // Claude giả: trả lời đúng định dạng mà trang yêu cầu, để thử giao diện.
  const lastText = input => (typeof input === 'string' ? input : input[input.length - 1].content)
  const fullText = input => (typeof input === 'string' ? input : input.map(t => t.content).join('\n'))
  const fake = input => {
    const t = fullText(input)
    if (t.includes('đúng MỘT bài')) return JSON.stringify({ kg: window.__zero ? 0 : 12, reps: '10/10/9', note: window.__zero ? 'No history, so I cannot give a weight.' : 'Lần trước đủ rep ở 11kg, tăng nhẹ lên 12kg.' })
    if (t.includes('"items"')) {
      const ids = (/các id: ([^)]+)\)/.exec(t)?.[1] || '').split(',').map(s => s.trim()).filter(Boolean)
      return JSON.stringify({ summary: 'Buổi lưng hôm nay: giữ tạ bài chính vì lần trước thấy nặng, tăng nhẹ bài phụ.', items: ids.map((id, i) => ({ id, kg: i % 2 ? 6 : 8, reps: '10/10/10', note: i % 2 ? 'Lần trước đủ rep, tăng 1kg.' : 'Giữ tạ, tập trung kỹ thuật.' })) })
    }
    if (t.includes('"table"')) {
      return JSON.stringify({
        stage: 'Tuần 6/16 · Tăng khối lượng', level: 'Bạn đã qua giai đoạn làm quen và đang tăng khối lượng. Cân nặng tăng từ 61 lên 68kg trong 1 tháng.',
        adherence: '14/20 buổi chính, đều nhưng hụt buổi thứ sáu.', highlights: ['Cân nặng tăng ổn định', 'Bài chính lên tạ đều'], concerns: ['Bỏ buổi thân dưới B 2 tuần liền', 'Cần ngủ đủ khi tăng tải'],
        table: [{ exercise: 'Chèo tạ một tay', now: '8kg × 10/10/9', trend: 'lên', next: '8kg × 10/10/10', advice: 'Giữ tạ tới khi đủ rep' }, { exercise: 'Goblet squat', now: '12kg × 12/12/12', trend: 'chững', next: '14kg × 8-10', advice: 'Tăng tạ, hạ chậm 3 giây' }],
        week: [1, 2, 3, 4, 5, 6, 7].map(i => ({ day: `2026-11-${String(27 + i > 30 ? 27 + i - 30 : 27 + i).padStart(2, '0')}`, plan: 'Thân trên A', tip: 'Khởi động vai kỹ' })),
        weight: 'Tăng 7kg trong 5 tuần là nhanh; theo dõi vòng bụng.', nextSteps: ['Ngủ 7-8 tiếng', 'Thêm 1 buổi chạy nhẹ'],
      })
    }
    return `## Ý tưởng\n- Mở rộng phần **mục tiêu** thành 3 bước cụ thể\n- Thêm ví dụ thực tế cho đoạn: "${lastText(input).slice(0, 40)}"\n\n| Ý | Vì sao |\n|---|---|\n| A | nhanh |\n\n1. Câu hỏi gợi mở: bạn muốn ai đọc trang này?`
  }
  const sample = async (input, opts = {}) => {
    const text = fake(input)
    await new Promise(r => setTimeout(r, 300))
    if (opts.signal?.aborted) throw { code: 'cancelled', message: 'cancelled' }
    let acc = ''
    for (const part of text.match(/[\s\S]{1,40}/g)) {
      acc += part
      opts.onText?.({ text: acc, delta: part })
      await new Promise(r => setTimeout(r, 15))
    }
    window.__samples = (window.__samples || 0) + 1
    return { text, truncated: false, modelTierApplied: 'default' }
  }
  sample.json = async (input, opts) => JSON.parse((await sample(input, opts)).text)
  window.__lastPrompt = null
  const caps = { db, assets, downloads, sample: Object.assign((i, o) => ((window.__lastPrompt = typeof i === 'string' ? i : JSON.stringify(i)), sample(i, o)), { json: (i, o) => ((window.__lastPrompt = typeof i === 'string' ? i : JSON.stringify(i)), sample.json(i, o)) }) }
  window.claude = { use: name => new Promise(r => setTimeout(() => r(caps[name] ?? null), 30)) }
})()
