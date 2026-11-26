import { ArrowUp, Copy, CornerDownLeft, Lightbulb, ListTree, MessageSquareWarning, PenLine, Replace, RotateCcw, Sparkles, Square, Target, Text, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useI18n } from 'myspace/lib/i18n'
import { aiErrorText, aiGone, getAi, type AiMessage } from '../cloud/ai'
import { notify } from '../cloud/downloads'
import { mdToHtml } from '../cloud/md'
import './write-ai.css'

// "Cùng nghĩ với Claude" trong chế độ Viết: bạn viết, Claude cùng brainstorm, phản biện, đưa giải pháp,
// viết tiếp... dựa trên trang đang mở (hoặc đoạn đang bôi đen). Trả lời chèn thẳng vào trang được.

type Action = { id: string; icon: ReactNode; vi: string; en: string; ask: string; needsSel?: boolean }

const ACTIONS: Action[] = [
  { id: 'ideas', icon: <Lightbulb size={15} />, vi: 'Gợi ý ý tưởng', en: 'Ideas', ask: 'Brainstorm cùng tôi: đưa 5-7 ý tưởng hoặc hướng mới để phát triển nội dung này, mỗi ý 1-2 câu, rồi thêm 2 câu hỏi gợi mở để tôi nghĩ tiếp.' },
  { id: 'critique', icon: <MessageSquareWarning size={15} />, vi: 'Phản biện', en: 'Critique', ask: 'Phản biện thẳng thắn: chỉ ra điểm yếu, lỗ hổng lập luận, giả định chưa kiểm chứng và điều còn thiếu. Mỗi điểm kèm một gợi ý sửa.' },
  { id: 'solve', icon: <Target size={15} />, vi: 'Đưa giải pháp', en: 'Solutions', ask: 'Xác định vấn đề chính đang được nói tới, rồi đề xuất 3 giải pháp cụ thể. Mỗi giải pháp có ưu điểm, nhược điểm và bước làm đầu tiên. Kết thúc bằng giải pháp bạn khuyên chọn và lý do.' },
  { id: 'continue', icon: <PenLine size={15} />, vi: 'Viết tiếp', en: 'Continue', ask: 'Viết tiếp 1-3 đoạn nối liền nội dung này, giữ đúng giọng văn và ngôi kể. Chỉ đưa phần viết tiếp, không bình luận.' },
  { id: 'summary', icon: <Text size={15} />, vi: 'Tóm tắt', en: 'Summarize', ask: 'Tóm tắt thành 3-5 gạch đầu dòng và một câu kết luận.' },
  { id: 'outline', icon: <ListTree size={15} />, vi: 'Sắp xếp ý', en: 'Outline', ask: 'Sắp xếp lại các ý thành một dàn ý rõ ràng: tiêu đề phần, gạch đầu dòng, thứ tự hợp lý. Giữ ý của tôi, không bịa thêm dữ kiện.' },
  { id: 'rewrite', icon: <Replace size={15} />, vi: 'Viết lại gọn', en: 'Tighten', ask: 'Viết lại đoạn đã chọn cho gọn và rõ hơn, giữ nguyên ý. Chỉ đưa đoạn viết lại.', needsSel: true },
]

const editorEl = () => (document.querySelector('.workspace .ProseMirror') as HTMLElement | null) ?? (document.querySelector('.ProseMirror') as HTMLElement | null)
const MAX = 12000

function pageText(): string {
  const ed = editorEl()
  const text = (ed?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim()
  return text.length > MAX ? `${text.slice(0, MAX)}\n…(phần sau bị cắt bớt)` : text
}

type Msg = AiMessage & { sel?: boolean }

export function WriteAi() {
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const [avail, setAvail] = useState<boolean | null>(null)
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [stream, setStream] = useState('')
  const [err, setErr] = useState('')
  const [sel, setSel] = useState('')
  const range = useRef<Range | null>(null)
  const ctl = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void getAi().then(a => setAvail(!!a))
    return () => ctl.current?.abort()
  }, [])

  // Nhớ đoạn đang bôi đen trong trang (bấm vào khung bên cạnh sẽ làm mất vùng chọn).
  useEffect(() => {
    const onSel = () => {
      const s = window.getSelection()
      const ed = editorEl()
      if (!s || !ed || s.rangeCount === 0) return
      const r = s.getRangeAt(0)
      if (!ed.contains(r.commonAncestorContainer)) return
      range.current = r.cloneRange()
      setSel(s.isCollapsed ? '' : s.toString().trim().slice(0, 4000))
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [msgs, stream])

  if (avail === false) return null

  const run = async (ask: string, label?: string) => {
    const ai = await getAi()
    if (!ai) return setAvail(false)
    const page = pageText()
    if (!page && !sel) {
      setErr(vi ? 'Trang đang trống. Viết vài dòng rồi hỏi Claude nhé.' : 'The page is empty. Write a few lines first.')
      return
    }
    const userTurn: Msg = { role: 'user', content: label ? `${label}${sel ? (vi ? ' (đoạn đã chọn)' : ' (selection)') : ''}` : ask, sel: !!sel }
    const history = [...msgs, userTurn]
    setMsgs(history)
    setQ('')
    setErr('')
    setBusy(true)
    setStream('')
    ctl.current = new AbortController()
    const rules: AiMessage = {
      role: 'user',
      content:
        `Bạn là người cùng suy nghĩ (thinking partner) với tôi khi viết. Trả lời ${vi ? 'bằng tiếng Việt' : 'in English'}, cụ thể, ngắn gọn, dùng Markdown (tiêu đề ngắn, gạch đầu dòng) khi hợp. ` +
        'Bám sát nội dung tôi viết, không bịa dữ kiện; nếu thiếu thông tin thì nói rõ cần gì.\n\n' +
        `Trang tôi đang viết:\n"""\n${page || '(trống)'}\n"""` +
        (sel ? `\n\nĐoạn tôi đang chọn (tập trung vào đoạn này):\n"""\n${sel}\n"""` : ''),
    }
    // Lời nhắn cuối cùng mang yêu cầu thật (nút bấm hoặc câu hỏi).
    const turns: AiMessage[] = [rules, ...msgs.slice(-10).map(({ role, content }) => ({ role, content })), { role: 'user', content: ask }]
    try {
      const { text } = await ai(turns, { signal: ctl.current.signal, cache: false, onText: u => setStream(u.text) })
      setMsgs([...history, { role: 'assistant', content: text, sel: !!sel }])
    } catch (e) {
      const keep = (e as { text?: string })?.text
      if (keep) setMsgs([...history, { role: 'assistant', content: keep, sel: !!sel }])
      if (aiGone(e)) setAvail(false)
      setErr(aiErrorText(e, vi))
    } finally {
      setBusy(false)
      setStream('')
    }
  }

  const insert = async (md: string, replace: boolean) => {
    const ed = editorEl()
    if (!ed) return notify(vi ? 'Không thấy trang đang mở.' : 'No page is open.')
    ed.focus()
    const s = window.getSelection()!
    const r = range.current && ed.contains(range.current.commonAncestorContainer) ? range.current.cloneRange() : null
    if (r && !replace) r.collapse(false)
    const target = r ?? (() => {
      const x = document.createRange()
      x.selectNodeContents(ed)
      x.collapse(false)
      return x
    })()
    s.removeAllRanges()
    s.addRange(target)
    await new Promise(res => setTimeout(res, 40)) // để trình soạn thảo kịp nhận vùng chọn mới
    const dt = new DataTransfer()
    dt.setData('text/html', mdToHtml(md))
    dt.setData('text/plain', md)
    ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    notify(replace ? (vi ? 'Đã thay đoạn đã chọn' : 'Selection replaced') : vi ? 'Đã chèn vào trang' : 'Inserted into the page')
  }

  const copy = async (md: string) => {
    try {
      await navigator.clipboard.writeText(md)
      notify(vi ? 'Đã chép' : 'Copied')
    } catch {
      notify(vi ? 'Không chép được, hãy bôi đen rồi chép tay.' : "Couldn't copy, select and copy manually.")
    }
  }

  const send = (e: FormEvent) => {
    e.preventDefault()
    const text = q.trim()
    if (text && !busy) void run(text)
  }

  return (
    <>
      {!open && (
        <button type="button" className="wai-fab" onClick={() => setOpen(true)} aria-label={vi ? 'Cùng nghĩ với Claude' : 'Think with Claude'}>
          <Sparkles size={17} />
          <span>{vi ? 'Cùng nghĩ' : 'Think with Claude'}</span>
        </button>
      )}
      {open && (
        <aside className="wai" aria-label={vi ? 'Cùng nghĩ với Claude' : 'Think with Claude'}>
          <header className="wai-head">
            <span className="wai-mark">
              <Sparkles size={16} />
            </span>
            <div className="wai-title">
              <strong>{vi ? 'Cùng nghĩ với Claude' : 'Think with Claude'}</strong>
              <small>{sel ? (vi ? `Đang dùng đoạn đã chọn · ${sel.length} ký tự` : `Using your selection · ${sel.length} chars`) : vi ? 'Đang dùng cả trang đang mở' : 'Using the whole open page'}</small>
            </div>
            {msgs.length > 0 && (
              <button type="button" className="icon-button" onClick={() => setMsgs([])} title={vi ? 'Cuộc trò chuyện mới' : 'New conversation'} aria-label={vi ? 'Cuộc trò chuyện mới' : 'New conversation'}>
                <RotateCcw size={16} />
              </button>
            )}
            <button type="button" className="icon-button" onClick={() => setOpen(false)} aria-label={vi ? 'Đóng' : 'Close'}>
              <X size={17} />
            </button>
          </header>

          <div className="wai-actions" role="group" aria-label={vi ? 'Việc nhanh' : 'Quick actions'}>
            {ACTIONS.filter(a => !a.needsSel || sel).map(a => (
              <button key={a.id} type="button" disabled={busy} onClick={() => void run(a.ask, vi ? a.vi : a.en)}>
                {a.icon}
                {vi ? a.vi : a.en}
              </button>
            ))}
          </div>

          <div className="wai-body">
            {msgs.length === 0 && !busy && (
              <div className="wai-empty">
                <p>{vi ? 'Viết ra suy nghĩ của bạn ở trang bên trái, rồi chọn một việc ở trên hoặc hỏi bất cứ điều gì.' : 'Write your thoughts on the page, then pick an action above or ask anything.'}</p>
                <p className="muted">{vi ? 'Mẹo: bôi đen một đoạn để Claude chỉ tập trung vào đoạn đó.' : 'Tip: select a passage to focus Claude on it.'}</p>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === 'user' ? (
                <p key={i} className="wai-q">
                  {m.content}
                </p>
              ) : (
                <div key={i} className="wai-a">
                  <div className="wai-md" dangerouslySetInnerHTML={{ __html: mdToHtml(m.content) }} />
                  <div className="wai-a-tools">
                    <button type="button" onClick={() => void insert(m.content, false)}>
                      <CornerDownLeft size={13} /> {vi ? 'Chèn vào trang' : 'Insert'}
                    </button>
                    {m.sel && (
                      <button type="button" onClick={() => void insert(m.content, true)}>
                        <Replace size={13} /> {vi ? 'Thay đoạn đã chọn' : 'Replace selection'}
                      </button>
                    )}
                    <button type="button" onClick={() => void copy(m.content)}>
                      <Copy size={13} /> {vi ? 'Chép' : 'Copy'}
                    </button>
                  </div>
                </div>
              ),
            )}
            {busy &&
              (stream ? (
                <div className="wai-a">
                  <div className="wai-md" dangerouslySetInnerHTML={{ __html: mdToHtml(stream) }} />
                </div>
              ) : (
                <p className="wai-thinking">
                  <span className="wai-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  {vi ? 'Claude đang nghĩ…' : 'Claude is thinking…'}
                </p>
              ))}
            {err && (
              <p className="wai-err" role="alert">
                {err}
              </p>
            )}
            <div ref={end} />
          </div>

          <form className="wai-form" onSubmit={send}>
            <textarea
              id="wai-input"
              rows={2}
              value={q}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send(e)
                }
              }}
              placeholder={vi ? 'Hỏi hoặc trao đổi tiếp… (Enter để gửi)' : 'Ask or keep talking… (Enter to send)'}
            />
            {busy ? (
              <button type="button" className="wai-send" onClick={() => ctl.current?.abort()} aria-label={vi ? 'Dừng' : 'Stop'}>
                <Square size={15} />
              </button>
            ) : (
              <button type="submit" className="wai-send" disabled={!q.trim()} aria-label={vi ? 'Gửi' : 'Send'}>
                <ArrowUp size={17} />
              </button>
            )}
          </form>
        </aside>
      )}
    </>
  )
}
