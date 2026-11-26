import { EXERCISES } from 'sotap/data/exercises'
import { exerciseText } from 'sotap/data/exercisesEn'
import { phaseOf, planOf } from 'sotap/data/plan'
import { daySlots } from 'sotap/lib/coach/personalPlan'
import { exerciseStats, trendOf } from 'sotap/lib/coach/metrics'
import type { Profile } from 'sotap/lib/coach/profile'
import { targetFor } from 'sotap/lib/coach/targetFor'
import { PLAN_WEEKS, START_DATE, TET_DATE, addDays, daysBetween, weekOf } from 'sotap/lib/dates'
import { parseOverrides, type Effort } from 'sotap/lib/overrides'
import type { LogIndex } from 'sotap/lib/progression'
import type { AppData } from 'sotap/lib/types'
import { RUN_ID } from 'sotap/lib/types'

// Gom số liệu Sổ tập thành một đoạn chữ ngắn gọn cho Claude đọc: kế hoạch 16 tuần, cân nặng, buổi tập
// gần đây, lịch sử từng bài, mục tiêu theo công thức của app. Claude không nhớ gì giữa các lần hỏi nên
// mỗi lần hỏi đều gửi kèm đoạn này.

export type CoachInput = {
  data: AppData
  logs: LogIndex
  profile: Profile
  effortOf: (date: string, id: string) => Effort | null
  today: string
}

const EFFORT = ['', 'nhẹ', 'vừa', 'nặng']
const READY = ['', 'mệt', 'ổn', 'tươi']
const name = (id: string) => (EXERCISES[id] ? exerciseText(EXERCISES[id], 'vi').name : id)

/** Các bài của buổi tạ ngày `date` kèm mục tiêu theo công thức (rỗng nếu không phải ngày tạ). */
export function dayTargets(c: CoachInput, date: string) {
  const plan = planOf(date)
  if (plan.type.rest || plan.type.run) return []
  const week = weekOf(date)
  const session = c.data.sessions.find(s => s.date === date)
  const o = parseOverrides(session?.overrides)
  const logged = new Set(c.logs.exerciseIds().filter(id => c.logs.get(date, id)))
  return daySlots(plan.typeId, week, c.profile, logged)
    .filter(s => !o.skip.includes(s.orig))
    .map(s => {
      const id = o.swap[s.orig] ?? s.id
      const ex = EXERCISES[id]
      const target = targetFor({ ex, date, week, index: c.logs, profile: c.profile, effortOf: c.effortOf, ready: o.ready ?? null })
      return { id, ex, target }
    })
}

function exerciseLines(c: CoachInput, ids: string[], perEx = 8): string[] {
  const out: string[] = []
  for (const id of ids) {
    const ex = EXERCISES[id]
    if (!ex || id === RUN_ID) continue
    const dates = c.logs.dates(id).filter(d => d <= c.today)
    if (!dates.length) continue
    const stats = exerciseStats(c.logs, ex)
    const kind = ex.timed ? 'bấm giờ (số là giây)' : ex.bodyweight ? 'không tạ' : 'tạ đơn, kg mỗi bên'
    out.push(`- ${name(id)} [${id}; ${ex.region === 'lower' ? 'thân dưới' : 'thân trên'}; ${ex.main ? 'bài chính' : 'bài phụ'}; ${kind}] xu hướng: ${trendOf(stats)}`)
    for (const d of dates.slice(-perEx)) {
      const l = c.logs.get(d, id)!
      const eff = c.effortOf(d, id)
      const note = parseOverrides(c.data.sessions.find(s => s.date === d)?.overrides).notes[id]
      out.push(`    ${d}: ${ex.bodyweight ? '' : `${l.kg}kg × `}${l.reps.join('/')}${eff ? ` · cảm giác ${EFFORT[eff]}` : ''}${note ? ` · ghi chú: "${note}"` : ''}`)
    }
  }
  return out
}

export function buildContext(c: CoachInput, focusDate?: string): string {
  const w = weekOf(c.today)
  const ph = phaseOf(w)
  const lines: string[] = []
  lines.push(`Hôm nay: ${c.today}. Tuần ${w}/${PLAN_WEEKS} của kế hoạch 16 tuần (bắt đầu ${START_DATE}, kết thúc trước Tết ${TET_DATE}, còn ${Math.max(0, daysBetween(c.today, TET_DATE))} ngày).`)
  lines.push(`Giai đoạn hiện tại: ${ph.n}. ${ph.d}`)
  lines.push('Lịch tuần: T2 thân trên A, T3 thân dưới A, T4 chạy nhẹ, T5 thân trên B, T6 thân dưới B, T7 nghỉ hoặc chạy nhẹ, CN nghỉ. Tập ở nhà, chỉ có tạ đơn và sàn, không có ghế.')
  lines.push(`Hồ sơ: mỗi lần tăng ${c.profile.step}kg (thân dưới gấp đôi), tạ nặng nhất có ${c.profile.maxKg}kg mỗi bên${c.profile.focus.length ? `, ưu tiên cơ: ${c.profile.focus.join(', ')}` : ''}${c.profile.dislike.length ? `, không thích: ${c.profile.dislike.map(name).join(', ')}` : ''}.`)
  lines.push(`Quy tắc tăng tạ của app (double progression): đủ rep tối đa ở mọi hiệp thì buổi sau tăng tạ; chưa đủ thì giữ tạ, thêm rep; 2 buổi liền dưới mức tối thiểu thì hạ tạ; tuần nhẹ giữ tạ, bớt hiệp.`)

  const weights = c.data.weights.filter(x => x.date <= c.today).sort((a, b) => (a.date < b.date ? -1 : 1))
  lines.push('')
  lines.push(`Cân nặng (${weights.length} lần): ${weights.map(x => `${x.date} ${x.kg}kg${x.note ? ` (${x.note})` : ''}`).join('; ') || 'chưa có'}`)

  const done = c.data.sessions.filter(s => s.done && s.date <= c.today && s.type !== 'profile')
  let planned = 0
  for (let i = 0; i <= Math.min(daysBetween(START_DATE, c.today), PLAN_WEEKS * 7 - 1); i++) {
    const ty = planOf(addDays(START_DATE, i)).type
    if (!ty.rest && !ty.optional) planned++
  }
  lines.push(`Buổi đã hoàn thành: ${done.length}/${planned} buổi chính đến hôm nay.`)
  let runMin = 0
  let runKm = 0
  for (const s of c.data.sets) if (s.exerciseId === RUN_ID) (runMin += s.reps), (runKm += s.kg)
  if (runMin) lines.push(`Chạy bộ: tổng ${runMin} phút, ${Math.round(runKm * 10) / 10} km.`)

  const recent = c.data.sessions
    .filter(s => s.type !== 'profile' && s.date <= c.today && daysBetween(s.date, c.today) <= 21)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  if (recent.length) {
    lines.push('')
    lines.push('3 tuần gần đây (ngày · buổi · xong? · sẵn sàng · ghi chú):')
    for (const s of recent) {
      const o = parseOverrides(s.overrides)
      lines.push(`- ${s.date} · ${planOf(s.date).type.label} · ${s.done ? 'xong' : 'chưa xong'}${o.ready ? ` · ${READY[o.ready]}` : ''}${s.note ? ` · "${s.note}"` : ''}`)
    }
  }

  lines.push('')
  lines.push('Lịch sử từng bài (ngày: tạ × rep từng hiệp):')
  const hist = exerciseLines(c, c.logs.exerciseIds())
  lines.push(...(hist.length ? hist : ['- Chưa ghi bài nào.']))

  const day = focusDate ?? c.today
  const targets = dayTargets(c, day)
  if (targets.length) {
    lines.push('')
    lines.push(`Buổi ${planOf(day).type.label} ngày ${day}, mục tiêu theo công thức của app:`)
    for (const { id, ex, target } of targets) {
      lines.push(`- ${name(id)} [${id}]: ${ex.bodyweight ? '' : target.kg ? `${target.kg}kg × ` : 'chưa có tạ gợi ý (lần đầu) × '}${target.reps.join('/')} (${target.kind}${target.prevKg ? `, lần trước ${target.prevKg}kg` : ''})`)
    }
  }
  const next: string[] = []
  for (let i = 1; i <= 7; i++) {
    const d = addDays(c.today, i)
    next.push(`${d} ${planOf(d).type.label}`)
  }
  lines.push('')
  lines.push(`7 ngày tới theo lịch: ${next.join('; ')}.`)
  return lines.join('\n')
}

export const COACH_ROLE =
  'Bạn là huấn luyện viên thể hình cá nhân, nói tiếng Việt ngắn gọn, thân thiện, xưng "bạn". Chỉ dựa trên số liệu được đưa; ' +
  'không bịa số. Ưu tiên an toàn: có ghi chú đau thì khuyên giữ hoặc giảm tạ và nhắc hỏi bác sĩ nếu đau kéo dài. ' +
  'Mức tạ là tạ đơn mỗi bên, làm tròn tới 0,5kg hoặc 1kg và không vượt tạ nặng nhất người tập có.'
