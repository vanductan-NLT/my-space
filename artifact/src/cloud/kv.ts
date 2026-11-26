import { useSyncExternalStore } from 'react'
import { Mirror } from './mirror'

// Kho khoá/giá trị nhỏ dùng chung (báo cáo của huấn luyện viên Claude, gợi ý mức tạ theo ngày...).
// Bản trên máy ở localStorage (tiền tố ms-kv:), bản gốc trên kho của artifact (bảng `kv`).

const PREFIX = 'ms-kv:'
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

function raw(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key)
  } catch {
    return memory.get(key) ?? null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, value)
  } catch {
    if (value === null) memory.delete(key)
    else memory.set(key, value)
  }
}

export const kvMirror = new Mirror('kv', { read: k => raw(k) ?? undefined })

export function kvRead<T>(key: string): T | null {
  const v = raw(key)
  if (!v) return null
  try {
    return JSON.parse(v) as T
  } catch {
    return null
  }
}

export function kvWrite(key: string, value: unknown) {
  write(key, value === null || value === undefined ? null : JSON.stringify(value))
  kvMirror.mark(key)
  listeners.forEach(l => l())
}

export function useKv<T>(key: string): T | null {
  const s = useSyncExternalStore(
    cb => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => raw(key),
  )
  if (!s) return null
  try {
    return JSON.parse(s) as T
  } catch {
    return null
  }
}

/** Tải từ kho về máy trước khi vẽ. */
export async function bootKv() {
  await kvMirror.flushNow()
  try {
    const remote = await kvMirror.table.loadAll()
    const pending = kvMirror.pendingKeys()
    for (const [k, v] of remote) if (!pending.has(k)) write(k, v)
  } catch {
    /* không có kho: dùng bản trên máy */
  }
}
