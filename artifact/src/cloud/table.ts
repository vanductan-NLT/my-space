import { getDb, withRetry, type CloudDb } from './runtime'

// Một "bảng" trên kho dữ liệu của artifact: mỗi bản ghi là một chuỗi JSON theo khoá.
// Kho giới hạn 256 KiB mỗi tài liệu, nên bản ghi lớn (trang viết dài, bảng vẽ có ảnh) được cắt
// thành nhiều mẩu ở bộ sưu tập phụ `<tên>__c`. Mẩu được ghi trước, tài liệu chính ghi sau cùng,
// nên người đọc không bao giờ thấy tài liệu chính trỏ tới mẩu chưa có.
//
// Tài liệu chính: { k: khoá gốc, s: json }          (bản ghi nhỏ)
//                 { k: khoá gốc, n: số mẩu, u }     (bản ghi lớn)
// Mẩu:            { k: khoá gốc, i: thứ tự, s: phần json }

/** Tối đa ký tự mỗi mẩu: 60 nghìn ký tự, kể cả chữ có dấu (3 byte) vẫn dưới 256 KiB. */
export const CHUNK_CHARS = 60_000
const PAGE = 400

const SAFE = /^[A-Za-z0-9_\-.~:@+]{1,150}$/

function fnv(s: string, seed: number): string {
  let h = seed >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** Đổi khoá bất kỳ thành tên tài liệu hợp lệ (chữ, số và _ - . ~ : @ +). */
export function docId(key: string): string {
  if (SAFE.test(key) && key !== '.' && key !== '..') return key
  return `h${fnv(key, 2166136261)}${fnv(key, 0x9e3779b9)}${key.length.toString(36)}`
}

export class CloudTable {
  /** Số mẩu đang có trên kho cho mỗi khoá (để xoá mẩu thừa khi bản ghi nhỏ lại). */
  private chunks = new Map<string, number>()
  /** Chuỗi JSON đã chắc chắn nằm trên kho, để không ghi lại khi không đổi. */
  private remote = new Map<string, string>()

  constructor(readonly name: string) {}

  private get chunkName() {
    return `${this.name}__c`
  }

  /** Bản ghi này trên kho có đúng bằng giá trị đang có không (bỏ qua lần ghi thừa). */
  isSynced(key: string, json: string | undefined): boolean {
    return json === undefined ? !this.remote.has(key) : this.remote.get(key) === json
  }

  /** Đọc toàn bộ bảng: khoá -> chuỗi JSON. Ném lỗi nếu không đọc được. */
  async loadAll(db?: CloudDb | null): Promise<Map<string, string>> {
    db ??= await getDb()
    if (!db) throw new Error('no-db')
    const coll = db.collection(this.name)
    const out = new Map<string, string>()
    const big: { key: string; n: number }[] = []
    let last: string | null = null
    for (;;) {
      const q = last === null ? coll.orderBy('k').limit(PAGE) : coll.where('k', '>', last).orderBy('k').limit(PAGE)
      const snap = await withRetry(() => q.get())
      for (const d of snap.docs) {
        const v = d.data()
        if (!v || typeof v.k !== 'string') continue
        if (typeof v.s === 'string') {
          out.set(v.k, v.s)
          this.chunks.set(v.k, 0)
        } else if (typeof v.n === 'number' && v.n > 0) big.push({ key: v.k, n: v.n })
      }
      if (snap.docs.length < PAGE) break
      const tail = snap.docs[snap.docs.length - 1].data()?.k
      if (typeof tail !== 'string' || tail === last) break
      last = tail
    }
    for (const { key, n } of big) {
      const snap = await withRetry(() => db!.collection(this.chunkName).where('k', '==', key).limit(1000).get())
      const parts: string[] = []
      for (const d of snap.docs) {
        const v = d.data()
        if (v && typeof v.i === 'number' && typeof v.s === 'string' && v.i < n) parts[v.i] = v.s
      }
      this.chunks.set(key, Math.max(n, snap.docs.length))
      if (parts.length === n && parts.every(p => typeof p === 'string')) out.set(key, parts.join(''))
      else console.warn(`[cloud] ${this.name}/${key}: thiếu mẩu, bỏ qua bản ghi`)
    }
    this.remote = new Map(out)
    return out
  }

  /** Ghi một bản ghi (chuỗi JSON). */
  async put(key: string, json: string, db?: CloudDb | null): Promise<void> {
    if (this.remote.get(key) === json) return
    db ??= await getDb()
    if (!db) throw new Error('no-db')
    const id = docId(key)
    const before = this.chunks.get(key) ?? 0
    const main = db.collection(this.name).doc(id)
    let n = 0
    if (json.length <= CHUNK_CHARS) {
      await withRetry(() => main.set({ k: key, s: json, u: Date.now() }))
    } else {
      n = Math.ceil(json.length / CHUNK_CHARS)
      const cc = db.collection(this.chunkName)
      for (let i = 0; i < n; i++) {
        const part = json.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS)
        await withRetry(() => cc.doc(`${id}~${i}`).set({ k: key, i, s: part }))
      }
      await withRetry(() => main.set({ k: key, n, u: Date.now() }))
    }
    await this.dropChunks(db, id, n, before)
    this.chunks.set(key, n)
    this.remote.set(key, json)
  }

  /** Xoá một bản ghi cùng các mẩu của nó. */
  async remove(key: string, db?: CloudDb | null): Promise<void> {
    db ??= await getDb()
    if (!db) throw new Error('no-db')
    const id = docId(key)
    await withRetry(() => db!.collection(this.name).doc(id).delete())
    await this.dropChunks(db, id, 0, this.chunks.get(key) ?? 0)
    this.chunks.delete(key)
    this.remote.delete(key)
  }

  private async dropChunks(db: CloudDb, id: string, from: number, to: number) {
    const cc = db.collection(this.chunkName)
    for (let i = from; i < to; i++) await withRetry(() => cc.doc(`${id}~${i}`).delete())
  }
}
