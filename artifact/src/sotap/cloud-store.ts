import type { AppData, Changes, PhotoRow, SessionRow, SetRow, WeightRow } from 'sotap/lib/types'
import { Mirror } from '../cloud/mirror'
import { getAssets } from '../cloud/runtime'

// Sổ tập Tân trên kho của artifact: mỗi ngày một bản ghi (khoá là ngày YYYY-MM-DD) gồm cân nặng,
// buổi tập, các hiệp và ảnh. Hồ sơ huấn luyện là ngày 2000-01-01 như bản Google Sheet.
// Khoảng 120 bản ghi cho 16 tuần, rất xa giới hạn của kho.

export type Day = {
  date: string
  weight?: { kg: number; note: string }
  session?: Omit<SessionRow, 'date'>
  /** khoá "exerciseId|setIndex" */
  sets?: Record<string, { kg: number; reps: number; updatedAt: string }>
  photo?: Omit<PhotoRow, 'date'>
}

const days = new Map<string, Day>()
let loaded: Promise<void> | null = null
let loadedAt = 0

const isEmpty = (d: Day) => !d.weight && !d.session && !d.photo && (!d.sets || Object.keys(d.sets).length === 0)

export const sotapMirror = new Mirror('st_days', {
  read: date => {
    const d = days.get(date)
    return d && !isEmpty(d) ? JSON.stringify(d) : undefined
  },
})

/** Ảnh nằm trong kho tài sản của artifact: địa chỉ có dạng /_blob/<id>. */
export const ASSET_PREFIX = '/_blob/'
/** Báo Sổ tập Tân tải lại số liệu (sau khi nhập dữ liệu). */
export const SOTAP_RELOAD_EVENT = 'sotap:reload'
export const assetIdOf = (url: string) => (url.startsWith(ASSET_PREFIX) ? url.slice(ASSET_PREFIX.length) : '')

async function load(): Promise<void> {
  const remote = await sotapMirror.table.loadAll()
  const pending = sotapMirror.pendingKeys()
  for (const date of [...days.keys()]) if (!pending.has(date) && !remote.has(date)) days.delete(date)
  for (const [date, json] of remote) {
    if (pending.has(date)) continue
    try {
      days.set(date, JSON.parse(json) as Day)
    } catch {
      /* bỏ qua bản ghi hỏng */
    }
  }
  loadedAt = Date.now()
}

function ensureLoaded(fresh = false): Promise<void> {
  if (!loaded || (fresh && Date.now() - loadedAt > 5_000)) {
    const p = load()
    loaded = p
    p.catch(() => {
      if (loaded === p) loaded = null // lần sau thử lại
    })
  }
  return loaded
}

export function toAppData(): AppData {
  const out: AppData = { weights: [], sessions: [], sets: [], photos: [] }
  for (const d of [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (d.weight) out.weights.push({ date: d.date, ...d.weight } as WeightRow)
    if (d.session) out.sessions.push({ date: d.date, ...d.session } as SessionRow)
    if (d.photo) out.photos.push({ date: d.date, ...d.photo } as PhotoRow)
    for (const [k, s] of Object.entries(d.sets ?? {})) {
      const cut = k.lastIndexOf('|')
      out.sets.push({ date: d.date, exerciseId: k.slice(0, cut), setIndex: Number(k.slice(cut + 1)), ...s } as SetRow)
    }
  }
  return out
}

/** Toàn bộ dữ liệu (đọc lại từ kho khi fresh). */
export async function getAll(fresh = false): Promise<AppData> {
  await ensureLoaded(fresh)
  return toAppData()
}

const dayOf = (date: string): Day => {
  let d = days.get(date)
  if (!d) days.set(date, (d = { date }))
  return d
}

/** Áp một lô thay đổi lên bản trên máy rồi đẩy lên kho. Ném lỗi nếu chưa lưu được. */
export async function applyChanges(c: Changes): Promise<void> {
  await ensureLoaded()
  const touched = new Set<string>()
  const oldAssets: string[] = []
  for (const w of c.weights ?? []) {
    dayOf(w.date).weight = { kg: w.kg, note: w.note ?? '' }
    touched.add(w.date)
  }
  for (const date of c.deleteWeights ?? []) {
    const d = days.get(date)
    if (d) delete d.weight
    touched.add(date)
  }
  for (const s of c.sessions ?? []) {
    const { date, ...rest } = s
    dayOf(date).session = rest
    touched.add(date)
  }
  for (const s of c.sets ?? []) {
    const d = dayOf(s.date)
    d.sets ??= {}
    d.sets[`${s.exerciseId}|${s.setIndex}`] = { kg: s.kg, reps: s.reps, updatedAt: s.updatedAt }
    touched.add(s.date)
  }
  for (const p of c.photos ?? []) {
    const d = dayOf(p.date)
    const old = d.photo?.url
    if (old && old !== p.url && assetIdOf(old)) oldAssets.push(assetIdOf(old))
    const { date: _date, ...rest } = p
    d.photo = rest
    touched.add(p.date)
  }
  for (const date of touched) sotapMirror.mark(date)
  const ok = await sotapMirror.flushNow()
  if (!ok) throw new Error(sotapMirror.error || 'Chưa lưu được lên kho dữ liệu')
  // Chụp lại ảnh cùng ngày thì ảnh cũ không còn dòng nào trỏ tới: xoá khỏi kho tài sản.
  if (oldAssets.length) {
    const assets = await getAssets()
    for (const id of oldAssets) await assets?.delete(id).catch(() => {})
  }
}

/** Dùng cho SyncEngine: thay cho POST /api/sync. */
export const sotapFetcher: typeof fetch = async (_input, init) => {
  try {
    const changes = JSON.parse(String(init?.body ?? '{}')) as Changes
    await applyChanges(changes)
    return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Không lưu được'
    return new Response(JSON.stringify({ error }), { status: 503, headers: { 'Content-Type': 'application/json' } })
  }
}
