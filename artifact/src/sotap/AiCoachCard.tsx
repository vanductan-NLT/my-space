import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from 'sotap/components/Icon'
import { useNav } from 'sotap/components/nav'
import { aiErrorText, aiGone, getAi, type AiMessage } from '../cloud/ai'
import { kvWrite, useKv } from '../cloud/kv'
import { mdToHtml } from '../cloud/md'
import { buildContext, COACH_ROLE } from './coach-ai'
import { useData } from './DataProvider'
import { useI18n } from './Prefs'

// "Huấn luyện viên Claude" ở tab Tiến độ: bảng tập cá nhân hóa (mỗi bài: đang ở mức nào, xu hướng, buổi tới
// nên làm gì), bạn đang ở đâu so với kế hoạch, điểm tốt, điều cần để ý, 7 ngày tới, và ô hỏi đáp.
// Báo cáo gần nhất được lưu trên cloud nên mở máy khác vẫn thấy.

type Row = { exercise: string; now: string; trend: string; next: string; advice: string }
type Report = {
  at: string
  stage: string
  level: string
  adherence: string
  highlights: string[]
  concerns: string[]
  table: Row[]
  week: { day: string; plan: string; tip: string }[]
  weight: string
  nextSteps: string[]
}

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => String(x)).filter(Boolean).slice(0, 6) : [])
const TREND: Record<string, string> = { lên: 'up', up: 'up', giữ: 'flat', steady: 'flat', chững: 'stall', stalled: 'stall', giảm: 'down', down: 'down', mới: 'new', new: 'new' }

export function AiCoachCard() {
  const { t, lang } = useI18n()
  const vi = lang === 'vi'
  const { data, logs, profile, effortOf } = useData()
  const { today } = useNav()
  const report = useKv<Report>('sotap-ai-report')
  const [avail, setAvail] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [chat, setChat] = useState<AiMessage[]>([])
  const [streaming, setStreaming] = useState('')
  const [asking, setAsking] = useState(false)
  const ctl = useRef<AbortController | null>(null)

  useEffect(() => {
    void getAi().then(a => setAvail(!!a))
    return () => ctl.current?.abort()
  }, [])

  if (avail === false) return null
  const context = () => buildContext({ data, logs, profile, effortOf, today })

  const build = async () => {
    const ai = await getAi()
    if (!ai) return setAvail(false)
    setBusy(true)
    setErr('')
    ctl.current = new AbortController()
    const prompt = `${COACH_ROLE}

${context()}

Nhiệm vụ: đánh giá tiến độ và lập bảng tập cá nhân hóa cho người này. Trả lời ${vi ? 'bằng tiếng Việt' : 'in English'}, chỉ một JSON đúng dạng:
{
 "stage": "tuần và giai đoạn, ngắn gọn",
 "level": "2-3 câu: đang ở đâu so với kế hoạch và so với lúc bắt đầu, có dẫn số liệu",
 "adherence": "số buổi đã xong / số buổi đến hạn và nhận xét ngắn",
 "highlights": ["điểm làm tốt, tối đa 4 ý"],
 "concerns": ["điều cần để ý, tối đa 4 ý"],
 "table": [{"exercise": "tên bài", "now": "mức hiện tại, ví dụ 12kg × 10/10/9", "trend": "lên|giữ|chững|giảm|mới", "next": "mục tiêu buổi tới", "advice": "lời khuyên tối đa 15 từ"}],
 "week": [{"day": "YYYY-MM-DD", "plan": "buổi theo lịch", "tip": "nên làm gì hôm đó, tối đa 15 từ"}],
 "weight": "nhận xét cân nặng 1-2 câu",
 "nextSteps": ["việc nên làm trong tuần này, tối đa 3 ý"]
}
"table" gồm mọi bài đã từng ghi; "week" là đúng 7 ngày tới.`
    try {
      const r = await ai.json<Record<string, unknown>>(prompt, { signal: ctl.current.signal, cache: false })
      const table = (Array.isArray(r.table) ? r.table : [])
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map(x => ({ exercise: String(x.exercise ?? ''), now: String(x.now ?? ''), trend: String(x.trend ?? ''), next: String(x.next ?? ''), advice: String(x.advice ?? '') }))
        .filter(x => x.exercise)
      const week = (Array.isArray(r.week) ? r.week : [])
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map(x => ({ day: String(x.day ?? ''), plan: String(x.plan ?? ''), tip: String(x.tip ?? '') }))
        .slice(0, 7)
      kvWrite('sotap-ai-report', {
        at: new Date().toISOString(),
        stage: String(r.stage ?? ''),
        level: String(r.level ?? ''),
        adherence: String(r.adherence ?? ''),
        highlights: arr(r.highlights),
        concerns: arr(r.concerns),
        table,
        week,
        weight: String(r.weight ?? ''),
        nextSteps: arr(r.nextSteps),
      } satisfies Report)
    } catch (e) {
      if (aiGone(e)) setAvail(false)
      setErr(aiErrorText(e, vi))
    } finally {
      setBusy(false)
    }
  }

  const ask = async (e: FormEvent) => {
    e.preventDefault()
    const question = q.trim()
    if (!question || asking) return
    const ai = await getAi()
    if (!ai) return setAvail(false)
    const turns: AiMessage[] = [...chat, { role: 'user', content: question }]
    setChat(turns)
    setQ('')
    setAsking(true)
    setStreaming('')
    setErr('')
    ctl.current = new AbortController()
    const rules: AiMessage = {
      role: 'user',
      content: `${COACH_ROLE} Trả lời ${vi ? 'bằng tiếng Việt' : 'in English'}, ngắn gọn (dưới 180 từ), dùng gạch đầu dòng khi liệt kê.\n\nSố liệu của người tập:\n${context()}`,
    }
    try {
      const { text } = await ai([rules, ...turns.slice(-8)], { signal: ctl.current.signal, cache: false, onText: u => setStreaming(u.text) })
      setChat([...turns, { role: 'assistant', content: text }])
    } catch (err2) {
      const keep = (err2 as { text?: string })?.text
      if (keep) setChat([...turns, { role: 'assistant', content: keep }])
      if (aiGone(err2)) setAvail(false)
      setErr(aiErrorText(err2, vi))
    } finally {
      setStreaming('')
      setAsking(false)
    }
  }

  const SUGGEST = vi
    ? ['Hôm nay mệt, chỉ có 30 phút thì tập gì?', 'Bài nào đang chững và nên làm gì?', 'Tuần tới nên tăng tạ bài nào?']
    : ['Tired today, only 30 minutes: what should I do?', 'Which lifts are stalling and why?', 'Which lifts should go heavier next week?']

  return (
    <section className="card ai-card ai-coach">
      <div className="ai-head">
        <span className="ai-badge" aria-hidden="true">
          <Icon name="sparkle" size={18} weight="fill" />
        </span>
        <div className="ai-head-text">
          <h2 className="h-lg">{t('Huấn luyện viên Claude', 'Claude coach')}</h2>
          <p className="muted small-note">
            {report
              ? t(`Bảng lập lúc ${new Date(report.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`, `Built ${new Date(report.at).toLocaleString()}`)
              : t('Tổng hợp số liệu tập, cân nặng và cảm giác thành bảng tập cho riêng bạn.', 'Turns your workouts, weight and effort into a plan made for you.')}
          </p>
        </div>
        <div className="ai-actions">
          {busy ? (
            <button type="button" className="btn" onClick={() => ctl.current?.abort()}>
              {t('Dừng', 'Stop')}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => void build()}>
              {report ? t('Làm mới bảng', 'Refresh') : t('Lập bảng cá nhân hóa', 'Build my plan')}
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
          {t('Claude đang tổng hợp, thường mất 20-60 giây…', 'Claude is putting it together, usually 20-60 seconds…')}
        </p>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}

      {report && !busy && (
        <div className="ai-report">
          <div className="ai-where">
            <p className="ai-stage">{report.stage}</p>
            <p className="ai-level">{report.level}</p>
            {report.adherence && <p className="muted">{report.adherence}</p>}
          </div>

          {report.table.length > 0 && (
            <div className="ai-block">
              <h3>{t('Bảng tập cá nhân hóa', 'Your personal plan')}</h3>
              <div className="ai-table-wrap">
                <table className="ai-table">
                  <thead>
                    <tr>
                      <th>{t('Bài', 'Exercise')}</th>
                      <th>{t('Hiện tại', 'Now')}</th>
                      <th>{t('Xu hướng', 'Trend')}</th>
                      <th>{t('Buổi tới', 'Next')}</th>
                      <th>{t('Lời khuyên', 'Advice')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.table.map((r, i) => (
                      <tr key={i}>
                        <th scope="row">{r.exercise}</th>
                        <td className="num">{r.now}</td>
                        <td>
                          <span className={`ai-trend ${TREND[r.trend.toLowerCase()] ?? 'flat'}`}>{r.trend}</span>
                        </td>
                        <td className="num ai-pick">{r.next}</td>
                        <td className="ai-why">{r.advice}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="ai-two">
            {report.highlights.length > 0 && (
              <div className="ai-block good">
                <h3>{t('Đang làm tốt', 'Going well')}</h3>
                <ul>{report.highlights.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            )}
            {report.concerns.length > 0 && (
              <div className="ai-block warn">
                <h3>{t('Cần để ý', 'Watch out')}</h3>
                <ul>{report.concerns.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            )}
          </div>

          {report.week.length > 0 && (
            <div className="ai-block">
              <h3>{t('7 ngày tới', 'Next 7 days')}</h3>
              <ol className="ai-week">
                {report.week.map((d, i) => (
                  <li key={i}>
                    <span className="num">{d.day.slice(5).split('-').reverse().join('/')}</span>
                    <b>{d.plan}</b>
                    <span className="muted">{d.tip}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {(report.weight || report.nextSteps.length > 0) && (
            <div className="ai-block">
              <h3>{t('Tuần này', 'This week')}</h3>
              {report.weight && <p>{report.weight}</p>}
              {report.nextSteps.length > 0 && <ul>{report.nextSteps.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            </div>
          )}
        </div>
      )}

      <div className="ai-block ai-ask">
        <h3>{t('Hỏi huấn luyện viên', 'Ask the coach')}</h3>
        {chat.length > 0 && (
          <div className="ai-chat" aria-live="polite">
            {chat.map((m, i) =>
              m.role === 'user' ? (
                <p key={i} className="ai-q">
                  {m.content}
                </p>
              ) : (
                <div key={i} className="ai-a" dangerouslySetInnerHTML={{ __html: mdToHtml(m.content) }} />
              ),
            )}
            {asking && (streaming ? <div className="ai-a" dangerouslySetInnerHTML={{ __html: mdToHtml(streaming) }} /> : <p className="ai-thinking">{t('Claude đang nghĩ…', 'Claude is thinking…')}</p>)}
          </div>
        )}
        {chat.length === 0 && (
          <div className="ai-suggest">
            {SUGGEST.map(s => (
              <button key={s} type="button" className="chip" onClick={() => setQ(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <form className="ai-form" onSubmit={e => void ask(e)}>
          <input id="ai-coach-q" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Ví dụ: vai phải hơi đau, buổi thân trên nên đổi gì?', 'e.g. my right shoulder hurts a bit, what should I change?')} />
          {asking ? (
            <button type="button" className="btn" onClick={() => ctl.current?.abort()}>
              {t('Dừng', 'Stop')}
            </button>
          ) : (
            <button type="submit" className="btn primary" disabled={!q.trim()}>
              {t('Hỏi', 'Ask')}
            </button>
          )}
        </form>
      </div>
    </section>
  )
}
