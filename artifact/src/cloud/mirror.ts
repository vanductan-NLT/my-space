import { errText, getDb } from './runtime'
import { CloudTable } from './table'

// Hàng đợi đồng bộ một chiều: nơi lưu cục bộ (IndexedDB, localStorage, bộ nhớ) -> kho của artifact.
// Ứng dụng ghi vào nơi lưu cục bộ như trước; mirror chỉ được báo "khoá này vừa đổi", chờ người dùng
// ngừng tay một chút, rồi đọc giá trị mới nhất và đẩy lên. Danh sách khoá chưa đẩy được giữ trong
// localStorage nên tải lại trang hay mất mạng vẫn không mất thay đổi.

export type Source = {
  /** Giá trị hiện tại dưới dạng chuỗi JSON, undefined nếu bản ghi đã bị xoá. */
  read(key: string): Promise<string | undefined> | string | undefined
}

export type SyncPhase = 'idle' | 'saving' | 'saved' | 'error' | 'offline'
export type SyncStatus = { phase: SyncPhase; error: string; pending: number }

const RETRY_MS = [3_000, 10_000, 30_000, 60_000]
const DEBOUNCE_MS = 900

// ---------- trạng thái chung cho cả app (một biểu tượng đám mây) ----------
const mirrors = new Set<Mirror>()
const listeners = new Set<() => void>()
let snapshot: SyncStatus = { phase: 'idle', error: '', pending: 0 }

function recompute() {
  let pending = 0
  let error = ''
  let saving = false
  let offline = false
  let saved = false
  for (const m of mirrors) {
    pending += m.pendingCount
    if (m.phase === 'error') error ||= m.error
    if (m.phase === 'saving') saving = true
    if (m.phase === 'offline') offline = true
    if (m.phase === 'saved') saved = true
  }
  const phase: SyncPhase = error ? 'error' : offline ? 'offline' : saving || pending ? 'saving' : saved ? 'saved' : 'idle'
  if (phase !== snapshot.phase || error !== snapshot.error || pending !== snapshot.pending) {
    snapshot = { phase, error, pending }
    listeners.forEach(l => l())
  }
}

export const syncStatus = () => snapshot
export function onSyncStatus(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
/** Gửi ngay mọi thay đổi đang chờ (khi rời trang, hoặc bấm thử lại). */
export function flushAll(): Promise<boolean[]> {
  return Promise.all([...mirrors].map(m => m.flushNow()))
}
export const hasUnsaved = () => [...mirrors].some(m => m.pendingCount > 0)

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function safeSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* bị chặn: hàng đợi chỉ nằm trong bộ nhớ */
  }
}

export class Mirror {
  readonly table: CloudTable
  phase: SyncPhase = 'idle'
  error = ''
  private dirty = new Map<string, number>() // khoá -> số lần đánh dấu (để biết có đổi trong lúc đang gửi)
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private running: Promise<boolean> | null = null
  private readonly pendingKey: string

  constructor(
    name: string,
    private readonly source: Source,
  ) {
    this.table = new CloudTable(name)
    this.pendingKey = `cloud-pending:${name}`
    try {
      const raw = safeGet(this.pendingKey)
      if (raw) for (const k of JSON.parse(raw) as string[]) this.dirty.set(k, 1)
    } catch {
      /* hỏng: bỏ qua */
    }
    mirrors.add(this)
    recompute()
  }

  get pendingCount() {
    return this.dirty.size
  }
  /** Các khoá có thay đổi chưa lên kho (đừng đè bằng dữ liệu kho khi tải về). */
  pendingKeys(): Set<string> {
    return new Set(this.dirty.keys())
  }

  private persist() {
    safeSet(this.pendingKey, this.dirty.size ? JSON.stringify([...this.dirty.keys()]) : null)
  }

  private set(phase: SyncPhase, error = '') {
    this.phase = phase
    this.error = error
    recompute()
  }

  /** Báo khoá vừa đổi ở nơi lưu cục bộ. */
  mark(key: string) {
    this.dirty.set(key, (this.dirty.get(key) ?? 0) + 1)
    this.persist()
    if (this.phase !== 'error') this.set('saving')
    else recompute()
    this.schedule(DEBOUNCE_MS)
  }

  private schedule(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flushNow(), ms)
  }

  /** Gửi hết hàng đợi. Trả true nếu không còn gì chờ. */
  flushNow(): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.running) return this.running.then(() => (this.dirty.size ? this.flushNow() : true))
    this.running = this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async run(): Promise<boolean> {
    if (!this.dirty.size) {
      if (this.phase === 'saving') this.set('saved')
      return true
    }
    const db = await getDb()
    if (!db) {
      this.set('offline', 'Chưa kết nối kho dữ liệu của Claude. Thay đổi vẫn nằm trên máy này.')
      return false
    }
    this.set('saving')
    try {
      for (const [key, version] of [...this.dirty]) {
        const json = await this.source.read(key)
        if (json === undefined) await this.table.remove(key, db)
        else await this.table.put(key, json, db)
        if (this.dirty.get(key) === version) this.dirty.delete(key)
        this.persist()
        recompute()
      }
      this.failures = 0
      if (this.dirty.size) return this.run()
      this.set('saved')
      return true
    } catch (e) {
      const wait = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]
      this.set('error', errText(e))
      this.schedule(wait)
      return false
    }
  }
}
