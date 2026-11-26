import { Mirror } from '../cloud/mirror'

// TanFlow lưu mọi thứ bằng localStorage, khoá bắt đầu bằng "focusflow-" (công việc, cài đặt Pomodoro,
// nhắc nhở...). Ở đây mỗi khoá là một bản ghi trên kho của artifact. Giao diện và ngôn ngữ thì theo
// My Space nên không đồng bộ.

export const TF_PREFIX = 'focusflow-'
const LOCAL_ONLY = new Set(['focusflow-theme', 'focusflow-language'])

const memory = new Map<string, string>()

export function kvGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null
  }
}

function rawSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    if (value === null) memory.delete(key)
    else memory.set(key, value)
  }
}

function localKeys(): string[] {
  const out = new Set(memory.keys())
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k) out.add(k)
    }
  } catch {
    /* chỉ có bộ nhớ */
  }
  return [...out].filter(k => k.startsWith(TF_PREFIX))
}

export const tanflowMirror = new Mirror('tf', { read: key => kvGet(key) ?? undefined })

/** Ghi một khoá và báo đẩy lên kho. */
export function kvSet(key: string, value: string | null) {
  if (kvGet(key) === value) return
  rawSet(key, value)
  if (key.startsWith(TF_PREFIX) && !LOCAL_ONLY.has(key)) tanflowMirror.mark(key)
}

/** Mọi khoá TanFlow đang có (để sao lưu). */
export function kvDump(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of localKeys()) {
    const v = kvGet(k)
    if (v !== null && !LOCAL_ONLY.has(k)) out[k] = v
  }
  return out
}

let booted: Promise<void> | null = null

/** Tải dữ liệu TanFlow từ kho về máy, gọi một lần trước khi vẽ TanFlow. */
export function bootTanflowCloud(): Promise<void> {
  booted ??= (async () => {
    await tanflowMirror.flushNow()
    try {
      const remote = await tanflowMirror.table.loadAll()
      const pending = tanflowMirror.pendingKeys()
      for (const k of localKeys()) if (!LOCAL_ONLY.has(k) && !remote.has(k) && !pending.has(k)) rawSet(k, null)
      for (const [k, v] of remote) if (!pending.has(k)) rawSet(k, v)
    } catch {
      /* không có kho: chạy bằng dữ liệu trên máy */
    }
  })()
  return booted
}
