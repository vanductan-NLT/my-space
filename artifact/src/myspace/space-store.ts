import { useSyncExternalStore } from 'react'
import { Mirror } from '../cloud/mirror'

// Bảng "Không gian": các nhóm ô (như màn hình chính N-Space). Cấu hình nằm trong một bản ghi
// trên kho của artifact (bảng `space`, khoá `launcher`), bản sao trên máy ở localStorage.

export type TileKind = 'mode' | 'page' | 'link'
export type TileColor = 'mint' | 'blue' | 'violet' | 'amber' | 'rose' | 'teal' | 'slate'
export type Tile = {
  id: string
  kind: TileKind
  title: string
  subtitle?: string
  icon: string
  color: TileColor
  /** mode: "/write"...; page: id trang Viết; link: địa chỉ https:// */
  target: string
}
export type Group = { id: string; title: string; tiles: Tile[] }
export type SpaceConfig = { v: 1; name: string; groups: Group[] }

const KEY = 'my-space:launcher'
const memory = new Map<string, string>()

function get(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return memory.get(KEY) ?? null
  }
}
function put(v: string) {
  try {
    localStorage.setItem(KEY, v)
  } catch {
    memory.set(KEY, v)
  }
}

export const spaceMirror = new Mirror('space', { read: k => (k === 'launcher' ? (get() ?? undefined) : undefined) })

export const uid = () => Math.random().toString(36).slice(2, 10)

export function defaultConfig(): SpaceConfig {
  const mode = (title: string, subtitle: string, icon: string, color: TileColor, target: string): Tile => ({ id: uid(), kind: 'mode', title, subtitle, icon, color, target })
  return {
    v: 1,
    name: 'Tân',
    groups: [
      {
        id: uid(),
        title: 'Cổng chính',
        tiles: [
          mode('Việc', 'việc hôm nay', 'ListTodo', 'mint', '/tasks'),
          mode('Viết', 'trang, ghi chú', 'FileText', 'blue', '/write'),
          mode('Vẽ', 'bảng vẽ', 'Brush', 'violet', '/create'),
        ],
      },
      {
        id: uid(),
        title: 'Tập trung & sức khỏe',
        tiles: [
          mode('TanFlow', 'pomodoro', 'Timer', 'amber', '/work'),
          mode('Sổ tập', 'sức khỏe', 'Dumbbell', 'rose', '/health'),
          mode('Khung ảnh', 'ảnh chụp màn hình', 'Aperture', 'teal', '/frame'),
        ],
      },
      { id: uid(), title: 'Liên kết', tiles: [] },
    ],
  }
}

let cache: { raw: string | null; value: SpaceConfig } | null = null
const listeners = new Set<() => void>()

export function readConfig(): SpaceConfig {
  const raw = get()
  if (cache && cache.raw === raw) return cache.value
  let value = defaultConfig()
  if (raw) {
    try {
      const v = JSON.parse(raw) as SpaceConfig
      if (v && v.v === 1 && Array.isArray(v.groups)) value = v
    } catch {
      /* hỏng: dùng mặc định */
    }
  }
  cache = { raw, value }
  return value
}

export function saveConfig(next: SpaceConfig) {
  put(JSON.stringify(next))
  spaceMirror.mark('launcher')
  listeners.forEach(l => l())
}

export function useSpaceConfig(): SpaceConfig {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    readConfig,
  )
}

/** Tải cấu hình từ kho trước khi vẽ. */
export async function bootSpaceCloud() {
  await spaceMirror.flushNow()
  try {
    const remote = await spaceMirror.table.loadAll()
    const json = remote.get('launcher')
    if (json && !spaceMirror.pendingKeys().has('launcher')) put(json)
  } catch {
    /* không có kho: dùng bản trên máy */
  }
}
