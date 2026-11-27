import { kvRead, kvWrite } from '../cloud/kv'

// Gợi ý mức tạ của Claude cho từng bài trong một ngày. Lưu chung một bản ghi theo ngày
// ("sotap-ai-day:<ngày>") để thẻ cả buổi và ô nhập của từng bài dùng cùng dữ liệu.

export type Pick = { id: string; kg: number; reps: string; note: string }
export type DayPicks = { at: string; summary: string; items: Pick[] }

export const dayKey = (date: string) => `sotap-ai-day:${date}`

export function cleanPick(x: unknown, id?: string): Pick | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const pid = String(id ?? o.id ?? '')
  const kg = Number(o.kg)
  if (!pid || !Number.isFinite(kg) || kg <= 0 || kg > 200) return null
  return { id: pid, kg: Math.round(kg * 4) / 4, reps: String(o.reps ?? ''), note: String(o.note ?? '').slice(0, 160) }
}

/** Thêm hoặc thay gợi ý của một bài, giữ nguyên các bài khác của ngày đó. */
export function savePick(date: string, p: Pick) {
  const cur = kvRead<DayPicks>(dayKey(date))
  const items = [...(cur?.items ?? []).filter(i => i.id !== p.id), p]
  kvWrite(dayKey(date), { at: new Date().toISOString(), summary: cur?.summary ?? '', items } satisfies DayPicks)
}
