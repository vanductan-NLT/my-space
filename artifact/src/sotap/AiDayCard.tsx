import { useEffect, useRef, useState } from 'react'
import { EXERCISES } from 'sotap/data/exercises'
import { exerciseText } from 'sotap/data/exercisesEn'
import { Icon } from 'sotap/components/Icon'
import { useNav } from 'sotap/components/nav'
import { aiErrorText, aiGone, getAi } from '../cloud/ai'
import { kvWrite, useKv } from '../cloud/kv'
import { buildContext, COACH_ROLE, dayTargets } from './coach-ai'
import { useData } from './DataProvider'
import { useI18n } from './Prefs'

// Thẻ "Claude gợi ý mức tạ" ở tab Hôm nay (ngày tạ). Đặt cạnh mục tiêu theo công thức để so sánh;
// gợi ý được lưu theo ngày nên mở lại không phải hỏi lại.

type DayAi = { at: string; summary: string; items: { id: string; kg: number; reps: string; note: string }[] }

export function AiDayCard({ date }: { date: string }) {
  const { t, lang } = useI18n()
  const { data, logs, profile, effortOf } = useData()
  const { today } = useNav()
  const saved = useKv<DayAi>(`sotap-ai-day:${date}`)
  const [avail, setAvail] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(true)
  const ctl = useRef<AbortController | null>(null)

  useEffect(() => {
    void getAi().then(a => setAvail(!!a))
    return () => ctl.current?.abort()
  }, [])

  const c = { data, logs, profile, effortOf, today }
  const targets = dayTargets(c, date)
  if (avail === false || !targets.length) return null
  const name = (id: string) => (EXERCISES[id] ? exerciseText(EXERCISES[id], lang).name : id)

  const ask = async () => {
    const ai = await getAi()
    if (!ai) return setAvail(false)
    setBusy(true)
    setErr('')
    ctl.current = new AbortController()
    const ids = targets.map(x => x.id)
    const prompt = `${COACH_ROLE}

${buildContext(c, date)}

Nhiệm vụ: đề xuất mức tạ và số rep cho TỪNG bài của buổi ngày ${date} (các id: ${ids.join(', ')}). Xét lịch sử, cảm giác, ghi chú, mức sẵn sàng và giai đoạn hiện tại. Được giữ, tăng hoặc giảm so với mục tiêu công thức, nhưng nói rõ vì sao.
Trả lời ${lang === 'vi' ? 'bằng tiếng Việt' : 'in English'}, chỉ một JSON đúng dạng:
{"summary": "1-2 câu nhận xét về buổi này", "items": [{"id": "<id bài>", "kg": <số kg mỗi bên, 0 nếu bài không tạ>, "reps": "<rep từng hiệp, ví dụ 10/10/9, hoặc 30s/30s/30s>", "note": "<vì sao, tối đa 20 từ>"}]}`
    try {
      const res = await ai.json<Omit<DayAi, 'at'>>(prompt, { signal: ctl.current.signal, cache: false })
      const items = Array.isArray(res?.items)
        ? res.items.filter(x => x && ids.includes(String(x.id))).map(x => ({ id: String(x.id), kg: Number(x.kg) || 0, reps: String(x.reps ?? ''), note: String(x.note ?? '') }))
        : []
      if (!items.length) throw { code: 'invalid_json' }
      kvWrite(`sotap-ai-day:${date}`, { at: new Date().toISOString(), summary: String(res.summary ?? ''), items })
      setOpen(true)
    } catch (e) {
      if (aiGone(e)) setAvail(false)
      setErr(aiErrorText(e, lang === 'vi'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card ai-card">
      <div className="ai-head">
        <span className="ai-badge" aria-hidden="true">
          <Icon name="sparkle" size={18} weight="fill" />
        </span>
        <div className="ai-head-text">
          <h2 className="h-lg">{t('Claude gợi ý mức tạ', 'Claude’s weight picks')}</h2>
          <p className="muted small-note">
            {saved
              ? t(`Hỏi lúc ${new Date(saved.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`, `Asked ${new Date(saved.at).toLocaleString()}`)
              : t('Claude đọc lịch sử, cảm giác và ghi chú của bạn rồi gợi ý tạ cho từng bài.', 'Claude reads your history, effort and notes, then suggests a weight for each exercise.')}
          </p>
        </div>
        <div className="ai-actions">
          {saved && (
            <button type="button" className="btn ghost" onClick={() => setOpen(o => !o)} aria-expanded={open}>
              {open ? t('Thu gọn', 'Hide') : t('Xem', 'Show')}
            </button>
          )}
          {busy ? (
            <button type="button" className="btn" onClick={() => ctl.current?.abort()}>
              {t('Dừng', 'Stop')}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => void ask()}>
              {saved ? t('Hỏi lại', 'Ask again') : t('Hỏi Claude', 'Ask Claude')}
            </button>
          )}
        </div>
      </div>
      {busy && (
        <p className="ai-thinking" role="status">
          <span className="ai-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {t('Claude đang xem số liệu của bạn…', 'Claude is looking at your numbers…')}
        </p>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {saved && open && !busy && (
        <>
          {saved.summary && <p className="ai-summary">{saved.summary}</p>}
          <div className="ai-table-wrap">
            <table className="ai-table">
              <thead>
                <tr>
                  <th>{t('Bài', 'Exercise')}</th>
                  <th>{t('Theo công thức', 'Formula')}</th>
                  <th>{t('Claude gợi ý', 'Claude')}</th>
                  <th>{t('Vì sao', 'Why')}</th>
                </tr>
              </thead>
              <tbody>
                {targets.map(({ id, ex, target }) => {
                  const s = saved.items.find(x => x.id === id)
                  const formula = `${ex.bodyweight ? '' : target.kg ? `${target.kg}kg × ` : t('Lần đầu · ', 'First time · ')}${target.reps.join('/')}`
                  const mine = s ? `${ex.bodyweight || !s.kg ? '' : `${s.kg}kg × `}${s.reps}` : '–'
                  const diff = s && !ex.bodyweight && s.kg ? Math.sign(s.kg - target.kg) : 0
                  return (
                    <tr key={id}>
                      <th scope="row">{name(id)}</th>
                      <td className="num">{formula}</td>
                      <td className={`num ai-pick${diff > 0 ? ' up' : diff < 0 ? ' down' : ''}`}>{mine}</td>
                      <td className="ai-why">{s?.note}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small-note">{t('Gợi ý để tham khảo. Đau khớp hay đau nhói thì dừng bài đó.', 'Suggestions only. Stop an exercise if a joint hurts.')}</p>
        </>
      )}
    </section>
  )
}
