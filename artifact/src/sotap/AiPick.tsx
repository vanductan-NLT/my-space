import { useEffect, useRef, useState } from 'react'
import { Icon } from 'sotap/components/Icon'
import type { Exercise } from 'sotap/data/exercises'
import { exerciseText } from 'sotap/data/exercisesEn'
import type { Target } from 'sotap/lib/coach/target'
import { aiErrorText, aiGone, getAi } from '../cloud/ai'
import { useKv } from '../cloud/kv'
import { cleanPick, dayKey, savePick, type DayPicks } from './ai-pick'
import { buildContext, COACH_ROLE } from './coach-ai'
import { useData } from './DataProvider'
import { useI18n } from './Prefs'

// Gợi ý của Claude nằm ngay trên ô nhập tạ của từng bài: bấm một cái để hỏi, bấm một cái nữa để điền.
// onApply điền tạ vào bài (rep giữ nguyên như đang có).

export function AiPick({ ex, date, target, kg, onApply }: { ex: Exercise; date: string; target: Target; kg: number; onApply: (kg: number) => void }) {
  const { t, lang, kg: fmt } = useI18n()
  const vi = lang === 'vi'
  const { data, logs, profile, effortOf } = useData()
  const saved = useKv<DayPicks>(dayKey(date))
  const pick = saved?.items.find(i => i.id === ex.id && i.kg > 0)
  const [avail, setAvail] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [applied, setApplied] = useState(false)
  const ctl = useRef<AbortController | null>(null)

  useEffect(() => {
    void getAi().then(a => setAvail(!!a))
    return () => ctl.current?.abort()
  }, [])
  // Khi đổi sang bài khác hoặc gợi ý mới, bỏ dấu "đã dùng" cũ.
  useEffect(() => setApplied(false), [ex.id, pick?.kg])

  if (avail === false || ex.bodyweight) return null

  const ask = async () => {
    const ai = await getAi()
    if (!ai) return setAvail(false)
    setBusy(true)
    setErr('')
    ctl.current = new AbortController()
    const name = exerciseText(ex, 'vi').name
    const prompt = `${COACH_ROLE}

${buildContext({ data, logs, profile, effortOf, today: date }, date)}

Nhiệm vụ: đề xuất mức tạ cho đúng MỘT bài là "${name}" [${ex.id}] trong buổi ngày ${date}. Xét lịch sử riêng của bài này (tạ, rep, cảm giác, ghi chú), mục tiêu theo công thức${target.kg ? ` (${target.kg}kg)` : ''}, mức sẵn sàng hôm nay và giai đoạn hiện tại. Được giữ, tăng hoặc giảm so với công thức, nhưng phải là mức tạ thực tế (làm tròn 0,5kg). BẮT BUỘC đưa một số kg lớn hơn 0: thiếu lịch sử thì lấy mục tiêu theo công thức, hoặc tạ của bài tương tự đã tập, làm mốc; tuyệt đối không trả 0 và không từ chối.
Trả lời ${vi ? 'bằng tiếng Việt' : 'in English'}, chỉ một JSON đúng dạng: {"kg": <số kg mỗi bên>, "reps": "<rep từng hiệp, ví dụ 10/10/9>", "note": "<vì sao, tối đa 20 từ>"}`
    try {
      const r = await ai.json<unknown>(prompt, { signal: ctl.current.signal, cache: false, modelTier: 'quick' })
      const p = cleanPick(r, ex.id)
      if (!p) throw { code: 'no_weight' }
      savePick(date, p)
    } catch (e) {
      if (aiGone(e)) setAvail(false)
      setErr(aiErrorText(e, vi))
    } finally {
      setBusy(false)
    }
  }

  const current = !!pick && kg > 0 && Math.abs(kg - pick.kg) < 0.01

  return (
    <div className="aipick" data-state={busy ? 'busy' : pick ? (current || applied ? 'used' : 'ready') : 'idle'}>
      <span className="aipick-ic" aria-hidden="true">
        <Icon name="sparkle" size={16} weight="fill" />
      </span>
      {busy ? (
        <>
          <span className="aipick-text">
            <span className="ai-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {t('Claude đang xem lịch sử bài này…', 'Claude is checking this lift…')}
          </span>
          <button type="button" className="btn small" onClick={() => ctl.current?.abort()}>
            {t('Dừng', 'Stop')}
          </button>
        </>
      ) : pick ? (
        <>
          <span className="aipick-text">
            <b className="num">
              {t('Claude gợi ý', 'Claude suggests')} {fmt(pick.kg)} kg
              {pick.reps ? ` · ${pick.reps}` : ''}
            </b>
            {pick.note && <small>{pick.note}</small>}
          </span>
          {current || applied ? (
            <span className="aipick-done">
              <Icon name="check" size={16} weight="bold" /> {t('Đang dùng', 'In use')}
            </span>
          ) : (
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                onApply(pick.kg)
                setApplied(true)
              }}
            >
              {t(`Dùng ${fmt(pick.kg)} kg`, `Use ${fmt(pick.kg)} kg`)}
            </button>
          )}
          <button type="button" className="aipick-again" onClick={() => void ask()} aria-label={t('Hỏi lại Claude', 'Ask Claude again')} title={t('Hỏi lại', 'Ask again')}>
            <Icon name="undo" size={16} />
          </button>
        </>
      ) : (
        <>
          <span className="aipick-text">
            <b>{t('Claude gợi ý tạ cho bài này', 'Let Claude pick the weight')}</b>
            <small>{t('Dựa trên lịch sử, cảm giác và ghi chú của bạn.', 'Based on your history, effort and notes.')}</small>
          </span>
          <button type="button" className="btn small primary" onClick={() => void ask()}>
            {t('Gợi ý', 'Suggest')}
          </button>
        </>
      )}
      {err && (
        <p className="err aipick-err" role="alert">
          {err}
        </p>
      )}
    </div>
  )
}
