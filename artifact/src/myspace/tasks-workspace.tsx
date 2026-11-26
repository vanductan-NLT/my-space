import { ArrowRight, CalendarClock, Check, ExternalLink, Hourglass, Plus, Trash2, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useI18n } from 'myspace/lib/i18n'
import { getDb, type CloudDb } from '../cloud/runtime'
import './tasks.css'

// Việc: danh sách việc hằng ngày (chuyển từ artifact "Việc của Tân"). Dữ liệu nằm thẳng trong kho của
// artifact, bảng `tasks` (mỗi việc một tài liệu, cùng trường như bản cũ) và `days` (tiến độ từng ngày),
// đọc trực tiếp nên việc do công cụ khác ghi vào (quét Messenger, Telegram) hiện ngay.

type Bucket = 'today' | 'todo' | 'waiting' | 'idea' | 'habit'
type Task = {
  id: string
  title: string
  bucket: Bucket
  status: 'open' | 'doing' | 'done'
  due?: string
  source?: string
  link?: string
  note?: string
  createdAt?: string
  doneAt?: string | null
  habitDone?: string | null
}
type Day = { date: string; done: number; total: number; pct: number; full: boolean }

type Live = {
  onSnapshot(next: (s: { docs: { id: string; data(): Record<string, unknown> | undefined }[]; metadata?: { fromCache: boolean } }) => void, err?: (e: unknown) => void): () => void
}
type Doc = { set(d: Record<string, unknown>): Promise<void>; update(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> }

const TZ = 'Asia/Ho_Chi_Minh'
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
const addDays = (s: string, n: number) => {
  const d = new Date(s + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const WD_VI = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WDS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const WDS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const fmtShort = (s: string) => {
  const p = s.split('-')
  return `${+p[2]}/${+p[1]}`
}
const byDue = (a: Task, b: Task) => {
  const ad = a.due || '9999'
  const bd = b.due || '9999'
  if (ad !== bd) return ad < bd ? -1 : 1
  return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1
}

const CACHE = 'my-space:tasks-cache'
function readCache(): { tasks: Task[]; days: Record<string, Day> } | null {
  try {
    const raw = localStorage.getItem(CACHE)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const STAGE_T = [0, 0.25, 0.45, 0.65, 0.85, 1]
const STAGE_C = [0, 0, 0, 0.55, 0.8, 1]

export default function TasksWorkspace() {
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const t = <T,>(a: T, b: T) => (vi ? a : b)
  const cached = useMemo(readCache, [])
  const [T, setT] = useState(todayStr)
  const [tasks, setTasks] = useState<Task[]>(cached?.tasks ?? [])
  const [days, setDays] = useState<Record<string, Day>>(cached?.days ?? {})
  const [phase, setPhase] = useState<'loading' | 'ready' | 'nodb' | 'error' | 'slow'>(cached ? 'ready' : 'loading')
  const [status, setStatus] = useState<{ text: string; err?: boolean } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [bucket, setBucket] = useState<Bucket>('todo')
  const [due, setDue] = useState('')
  const [burst, setBurst] = useState(0)
  const dbRef = useRef<CloudDb | null>(null)
  const lastPct = useRef<number | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout>>()
  const live = useRef(false)

  // Đổi ngày lúc nửa đêm.
  useEffect(() => {
    const timer = setInterval(() => setT(todayStr()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // Đăng ký nghe kho một lần.
  useEffect(() => {
    let unsubs: (() => void)[] = []
    let cancelled = false
    const slow = setTimeout(() => setPhase(p => (p === 'loading' ? 'slow' : p)), 10_000)
    void getDb().then(db => {
      if (cancelled) return
      if (!db) {
        setPhase(p => (p === 'ready' ? p : 'nodb'))
        return
      }
      dbRef.current = db
      const tasksCol = db.collection('tasks') as unknown as Live
      const daysCol = db.collection('days') as unknown as Live
      unsubs = [
        tasksCol.onSnapshot(
          snap => {
            const list = snap.docs.map(d => ({ ...(d.data() as Omit<Task, 'id'>), id: d.id }))
            setTasks(list)
            live.current = true
            if (!snap.metadata?.fromCache) {
              clearTimeout(slow)
              setPhase('ready')
            }
          },
          () => setPhase('error'),
        ),
        daysCol.onSnapshot(snap => {
          const map: Record<string, Day> = {}
          snap.docs.forEach(d => (map[d.id] = d.data() as Day))
          setDays(map)
        }),
      ]
    })
    return () => {
      cancelled = true
      clearTimeout(slow)
      unsubs.forEach(u => u())
    }
  }, [])

  useEffect(() => {
    if (!live.current) return
    try {
      localStorage.setItem(CACHE, JSON.stringify({ tasks, days }))
    } catch {
      /* đầy hoặc bị chặn */
    }
  }, [tasks, days])

  const progress = useMemo(() => {
    let done = 0
    let total = 0
    for (const x of tasks) {
      if (x.bucket === 'habit') {
        total++
        if (x.habitDone === T) done++
      } else if (x.bucket === 'today') {
        if (x.status === 'done') {
          if (x.doneAt === T) {
            total++
            done++
          }
        } else total++
      }
    }
    return { done, total, pct: total ? Math.round((done * 100) / total) : 0 }
  }, [tasks, T])

  // Pháo giấy khi vừa xong hết trong ngày.
  useEffect(() => {
    if (!live.current) return
    if (lastPct.current !== null && lastPct.current < 100 && progress.total > 0 && progress.pct === 100) setBurst(n => n + 1)
    lastPct.current = progress.pct
  }, [progress])

  const saveDay = useCallback(() => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      const db = dbRef.current
      if (!db || !progress.total) return
      const x = days[T]
      if (x && x.done === progress.done && x.total === progress.total) return
      void (db.doc(`days/${T}`) as unknown as Doc).set({ date: T, done: progress.done, total: progress.total, pct: progress.pct, full: progress.pct === 100 }).catch(() => {})
    }, 800)
  }, [progress, days, T])
  // Ghi tiến độ ngày khi số liệu đổi do chính mình bấm (sau lần tải đầu).
  const acted = useRef(false)
  useEffect(() => {
    if (acted.current) saveDay()
  }, [progress, saveDay])

  const say = (text: string, err = false) => {
    setStatus({ text, err })
    if (!err) setTimeout(() => setStatus(s => (s?.text === text ? null : s)), 2500)
  }
  const doc = (id: string) => (dbRef.current ? (dbRef.current.doc(`tasks/${id}`) as unknown as Doc) : null)
  const write = (id: string, patch: Partial<Task>) => {
    const d = doc(id)
    if (!d) return say(t('Chưa nối được cloud. Thử tải lại trang.', 'Cloud not connected. Try reloading.'), true)
    acted.current = true
    setTasks(list => list.map(x => (x.id === id ? { ...x, ...patch } : x)))
    d.update(patch as Record<string, unknown>).catch(e => say(t('Chưa lưu được: ', "Couldn't save: ") + ((e as { message?: string })?.message ?? ''), true))
  }
  const remove = (id: string) => {
    const d = doc(id)
    setPendingDelete(null)
    if (!d) return
    acted.current = true
    setTasks(list => list.filter(x => x.id !== id))
    d.delete().catch(() => say(t('Chưa xoá được.', "Couldn't delete."), true))
  }
  const add = (e: FormEvent) => {
    e.preventDefault()
    const name = title.trim()
    if (!name) return
    const id = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const data: Record<string, unknown> = { title: name, bucket, status: 'open', source: t('Tự ghi', 'Added by me'), createdAt: new Date().toISOString() }
    if (due) data.due = due
    const d = doc(id)
    if (!d) return say(t('Chưa nối được cloud. Thử tải lại trang.', 'Cloud not connected. Try reloading.'), true)
    acted.current = true
    setTasks(list => [...list, { ...(data as Omit<Task, 'id'>), id }])
    setTitle('')
    setDue('')
    d.set(data).then(
      () => say(t('Đã lưu: ', 'Saved: ') + name),
      err => say(t('Chưa thêm được: ', "Couldn't add: ") + ((err as { message?: string })?.message ?? ''), true),
    )
  }

  const open = tasks.filter(x => x.status !== 'done' && x.bucket !== 'habit')
  const today = open.filter(x => x.bucket === 'today').sort(byDue)
  const todo = open.filter(x => x.bucket === 'todo').sort(byDue)
  const waiting = open.filter(x => x.bucket === 'waiting').sort(byDue)
  const ideas = open.filter(x => x.bucket === 'idea').sort(byDue)
  const done = tasks
    .filter(x => x.status === 'done' && x.bucket !== 'habit' && x.doneAt && daysBetween(x.doneAt, T) <= 7)
    .sort((a, b) => ((a.doneAt ?? '') < (b.doneAt ?? '') ? 1 : -1))
  const todayDone = tasks.filter(x => x.status === 'done' && x.bucket === 'today' && x.doneAt === T)
  const habits = tasks.filter(x => x.bucket === 'habit')
  const late = open.filter(x => x.due && x.due <= T).length

  const dueChip = (x: Task) => {
    if (!x.due || x.status === 'done') return null
    const d = daysBetween(T, x.due)
    if (d < 0) return <span className="tk-pill late">{t(`Trễ ${-d} ngày · ${fmtShort(x.due)}`, `${-d}d late · ${fmtShort(x.due)}`)}</span>
    if (d === 0) return <span className="tk-pill late">{t('Hạn hôm nay', 'Due today')}</span>
    if (d <= 2) return <span className="tk-pill soon">{t(`Còn ${d} ngày · ${fmtShort(x.due)}`, `${d}d left · ${fmtShort(x.due)}`)}</span>
    return <span className="tk-pill">{t('Hạn ', 'Due ') + fmtShort(x.due)}</span>
  }

  const row = (x: Task) => (
    <li key={x.id} className={`tk-item${x.status === 'done' ? ' done' : ''}`}>
      <input
        id={`chk-${x.id}`}
        type="checkbox"
        className="tk-check"
        checked={x.status === 'done'}
        aria-label={t('Đánh dấu xong: ', 'Mark done: ') + x.title}
        onChange={e => write(x.id, e.target.checked ? { status: 'done', doneAt: T } : { status: 'open', doneAt: null })}
      />
      <div className="tk-body">
        <label className="tk-title" htmlFor={`chk-${x.id}`}>
          {x.title}
        </label>
        <div className="tk-meta">
          {dueChip(x)}
          {x.status === 'doing' && <span className="tk-pill soon">{t('Đang làm', 'In progress')}</span>}
          {x.source && <span>{x.source}</span>}
          {x.link && /^https?:\/\//.test(x.link) && (
            <a href={x.link} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={12} /> {t('Mở link', 'Open link')}
            </a>
          )}
          {x.status === 'done' && x.doneAt && <span>{t('Xong ', 'Done ') + fmtShort(x.doneAt)}</span>}
        </div>
        {x.note && <p className="tk-note">{x.note}</p>}
      </div>
      <div className="tk-acts">
        {x.status !== 'done' &&
          (x.bucket !== 'today' ? (
            <button type="button" onClick={() => write(x.id, { bucket: 'today' })}>
              <ArrowRight size={13} /> {t('Hôm nay', 'Today')}
            </button>
          ) : (
            <button type="button" onClick={() => write(x.id, { bucket: 'todo' })}>
              <Undo2 size={13} /> {t('Để sau', 'Later')}
            </button>
          ))}
        {x.status === 'open' && (
          <button type="button" onClick={() => write(x.id, { status: 'doing' })}>
            <Hourglass size={13} /> {t('Đang làm', 'Doing')}
          </button>
        )}
        {pendingDelete === x.id ? (
          <>
            <button type="button" className="danger" onClick={() => remove(x.id)}>
              <Trash2 size={13} /> {t('Xoá hẳn', 'Delete')}
            </button>
            <button type="button" onClick={() => setPendingDelete(null)}>
              <X size={13} /> {t('Huỷ', 'Cancel')}
            </button>
          </>
        ) : (
          <button type="button" aria-label={t('Bỏ việc này', 'Remove this task')} onClick={() => setPendingDelete(x.id)}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </li>
  )

  const list = (items: Task[]) => (items.length ? <ul className="tk-list">{items.map(row)}</ul> : null)

  // Cây lớn theo tiến độ.
  const stage = !progress.total || progress.pct === 0 ? 0 : progress.pct < 25 ? 1 : progress.pct < 50 ? 2 : progress.pct < 75 ? 3 : progress.pct < 100 ? 4 : 5
  const MSG_VI = [
    'Chưa có gì xong. Làm một việc nhỏ trước, hạt giống sẽ nảy mầm.',
    'Nảy mầm rồi. Làm tiếp một việc nữa.',
    'Cây con đang lên. Gần nửa ngày rồi.',
    'Đã có tán lá. Còn một đoạn nữa.',
    'Sắp xong. Thêm một việc là cây ra hoa.',
    'Xong hết hôm nay. Cây ra hoa rồi.',
  ]
  const MSG_EN = ['Nothing done yet. Start small and the seed sprouts.', 'Sprouted. One more.', 'A sapling. Almost half way.', 'Leaves are out. Keep going.', 'Nearly there. One more and it blooms.', 'All done today. It bloomed.']
  let streak = progress.total && progress.pct === 100 ? 1 : 0
  for (let d = addDays(T, -1); days[d]?.full; d = addDays(d, -1)) streak++
  const dayState = (d: string) => {
    if (d === T && progress.total) return progress.pct === 100 ? 2 : progress.pct > 0 ? 1 : 0
    const x = days[d]
    return x ? (x.full ? 2 : x.pct > 0 ? 1 : 0) : 0
  }
  const wd = new Date(T + 'T00:00:00Z').getUTCDay()

  return (
    <div className="tk">
      <div className="tk-inner">
        <header className="tk-head">
          <p className="tk-eyebrow">{`${(vi ? WD_VI : WD_EN)[wd]}, ${fmtShort(T)}`}</p>
          <h1>{t('Việc hôm nay', "Today's tasks")}</h1>
          <p className="tk-summary">
            <b>{t(`${today.length} việc hôm nay`, `${today.length} today`)}</b>
            {t(` · ${todo.length} việc chờ làm`, ` · ${todo.length} in backlog`)}
            {late > 0 && <b className="tk-late">{t(` · ${late} việc tới hạn hoặc trễ`, ` · ${late} due or late`)}</b>}
            {todayDone.length > 0 && t(` · đã xong ${todayDone.length}`, ` · ${todayDone.length} done`)}
          </p>
          {phase === 'nodb' && <p className="tk-status err">{t('Chưa nối được cloud của Claude, danh sách việc chưa tải được. Mở artifact trên claude.ai.', 'Not connected to the Claude cloud, so tasks could not load. Open the artifact on claude.ai.')}</p>}
          {phase === 'error' && <p className="tk-status err">{t('Mất kết nối tới danh sách việc. Tải lại trang.', 'Lost connection to the task list. Reload the page.')}</p>}
          {phase === 'slow' && <p className="tk-status">{t('Đang chờ cloud trả lời… danh sách có thể chưa mới nhất.', 'Waiting for the cloud… the list may be out of date.')}</p>}
        </header>

        <div className="tk-cols">
          <div className="tk-main">
            <form className="tk-add" onSubmit={add} autoComplete="off">
              <label htmlFor="tk-new-title" className="tk-eyebrow">
                {t('Ghi nhanh một việc', 'Quick add')}
              </label>
              <div className="tk-add-row">
                <input id="tk-new-title" value={title} onChange={e => setTitle(e.target.value)} placeholder={t('Ví dụ: up 2 bộ data lên Drive cho Nghĩa', 'e.g. upload the datasets to Drive')} />
                <select id="tk-new-bucket" value={bucket} onChange={e => setBucket(e.target.value as Bucket)} aria-label={t('Xếp vào', 'Put in')}>
                  <option value="today">{t('Hôm nay', 'Today')}</option>
                  <option value="todo">{t('Việc chờ làm', 'Backlog')}</option>
                  <option value="waiting">{t('Chờ người khác', 'Waiting on others')}</option>
                  <option value="idea">{t('Ý tưởng / để học', 'Ideas / to learn')}</option>
                  <option value="habit">{t('Thói quen hằng ngày', 'Daily habit')}</option>
                </select>
                <input id="tk-new-due" type="date" value={due} onChange={e => setDue(e.target.value)} aria-label={t('Hạn', 'Due date')} />
                <button type="submit" className="tk-primary" disabled={!title.trim()}>
                  <Plus size={16} /> {t('Thêm', 'Add')}
                </button>
              </div>
              {status && (
                <p className={`tk-status${status.err ? ' err' : ' ok'}`} role="status">
                  {status.text}
                </p>
              )}
            </form>

            <section className="tk-sec tk-today">
              <div className="tk-sec-head">
                <h2>{t('Hôm nay', 'Today')}</h2>
                <span className="tk-count">
                  {today.length}/3{today.length > 3 ? t(' · nhiều quá', ' · too many') : ''}
                </span>
              </div>
              <p className="tk-hint">{t('Tối đa 3 việc chính. Làm xong thì tick ngay.', 'Three main tasks at most. Tick them off as you go.')}</p>
              {list([...today, ...todayDone]) ?? <p className="tk-empty">{t('Chưa chọn việc nào cho hôm nay. Bấm “Hôm nay” ở một việc bên dưới.', 'Nothing picked for today. Press “Today” on a task below.')}</p>}
            </section>

            <section className="tk-sec">
              <div className="tk-sec-head">
                <h2>{t('Thói quen hằng ngày', 'Daily habits')}</h2>
                {habits.length > 0 && <span className="tk-count">{`${habits.filter(h => h.habitDone === T).length}/${habits.length}`}</span>}
              </div>
              {habits.length ? (
                <div className="tk-habits">
                  {habits.map(h => {
                    const on = h.habitDone === T
                    return (
                      <button key={h.id} id={`habit-${h.id}`} type="button" className={`tk-habit${on ? ' on' : ''}`} aria-pressed={on} onClick={() => write(h.id, { habitDone: on ? null : T })}>
                        <span className="dot">{on && <Check size={11} strokeWidth={3} />}</span>
                        {h.title}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="tk-empty">{t('Chưa có thói quen nào. Thêm ở ô ghi nhanh, chọn “Thói quen hằng ngày”.', 'No habits yet. Add one above and choose “Daily habit”.')}</p>
              )}
            </section>

            <section className="tk-sec">
              <div className="tk-sec-head">
                <h2>{t('Việc chờ làm', 'Backlog')}</h2>
                {todo.length > 0 && <span className="tk-count">{todo.length}</span>}
              </div>
              {list(todo) ?? <p className="tk-empty">{t('Không còn việc nào tồn.', 'Nothing in the backlog.')}</p>}
            </section>

            <section className="tk-sec">
              <div className="tk-sec-head">
                <h2>{t('Chờ người khác', 'Waiting on others')}</h2>
                {waiting.length > 0 && <span className="tk-count">{waiting.length}</span>}
              </div>
              {list(waiting) ?? <p className="tk-empty">{t('Không chờ ai.', 'Not waiting on anyone.')}</p>}
            </section>
          </div>

          <aside className="tk-side">
            <section className="tk-grow" aria-label={t('Tiến độ hôm nay', "Today's progress")}>
              <div className="tk-tree">
                <svg
                  viewBox="0 0 160 180"
                  role="img"
                  aria-label={t('Cái cây lớn dần theo tiến độ trong ngày', 'A tree that grows with today’s progress')}
                  data-stage={stage}
                  style={{ ['--t' as string]: STAGE_T[stage], ['--c' as string]: STAGE_C[stage] }}
                >
                  <ellipse className="soil" cx="80" cy="166" rx="60" ry="10" />
                  <ellipse className="seed" cx="80" cy="160" rx="6" ry="4" />
                  <path className="trunk" d="M76.5 166 Q77.5 120 78.5 70 L81.5 70 Q82.5 120 83.5 166 Z" />
                  <g className="sprout">
                    <ellipse cx="70" cy="68" rx="9" ry="5" transform="rotate(-30 70 68)" />
                    <ellipse cx="90" cy="68" rx="9" ry="5" transform="rotate(30 90 68)" />
                  </g>
                  <g className="canopy">
                    <circle className="l1" cx="80" cy="60" r="26" />
                    <circle className="l2" cx="56" cy="76" r="20" />
                    <circle className="l2" cx="104" cy="76" r="20" />
                    <circle className="l1" cx="68" cy="46" r="17" />
                    <circle className="l2" cx="94" cy="48" r="17" />
                  </g>
                  <g className="bloom">
                    <circle cx="70" cy="56" r="4" />
                    <circle cx="92" cy="50" r="4" />
                    <circle cx="58" cy="78" r="4" />
                    <circle cx="104" cy="80" r="4" />
                    <circle cx="82" cy="72" r="4" />
                    <circle cx="76" cy="38" r="3.5" />
                  </g>
                </svg>
                {burst > 0 && <Confetti key={burst} />}
              </div>
              <div className="tk-grow-info">
                <p className="tk-eyebrow">{t('Tiến độ hôm nay', "Today's progress")}</p>
                <p className="tk-pct">
                  {progress.pct}
                  <span>%</span>
                </p>
                <div className="tk-bar" aria-hidden="true">
                  <i style={{ width: `${progress.pct}%` }} />
                </div>
                <p className="tk-msg" aria-live="polite">
                  {progress.total ? (vi ? MSG_VI : MSG_EN)[stage] : t('Chọn vài việc cho hôm nay, cây sẽ bắt đầu lớn.', 'Pick a few tasks for today and the tree starts growing.')}
                </p>
                <p className="tk-sub">
                  {progress.total ? t(`Xong ${progress.done}/${progress.total} mục hôm nay`, `${progress.done}/${progress.total} done today`) : t('Chưa chọn việc nào cho hôm nay.', 'Nothing picked for today.')}
                </p>
                <p className="tk-streak">
                  <CalendarClock size={14} />
                  {streak > 0 ? t(`Chuỗi ${streak} ngày xong hết`, `${streak}-day streak`) : t('Xong hết một ngày để bắt đầu chuỗi.', 'Finish a whole day to start a streak.')}
                </p>
                <div className="tk-week">
                  {Array.from({ length: 7 }, (_, i) => {
                    const d = addDays(T, i - 6)
                    return (
                      <span key={d} className={`tk-day${i === 6 ? ' today' : ''}`}>
                        <i className={`s${dayState(d)}`} />
                        {i === 6 ? t('Nay', 'Now') : (vi ? WDS_VI : WDS_EN)[new Date(d + 'T00:00:00Z').getUTCDay()]}
                      </span>
                    )
                  })}
                </div>
              </div>
            </section>

            <details className="tk-sec tk-fold">
              <summary>
                <h2>{t('Ý tưởng / để học', 'Ideas / to learn')}</h2>
                <span className="tk-count">{ideas.length || ''}</span>
              </summary>
              {list(ideas) ?? <p className="tk-empty">{t('Chưa có ý tưởng nào.', 'No ideas yet.')}</p>}
            </details>
            <details className="tk-sec tk-fold">
              <summary>
                <h2>{t('Đã xong (7 ngày)', 'Done (7 days)')}</h2>
                <span className="tk-count">{done.length || ''}</span>
              </summary>
              {list(done) ?? <p className="tk-empty">{t('Chưa xong việc nào trong 7 ngày qua.', 'Nothing done in the last 7 days.')}</p>}
            </details>
          </aside>
        </div>
      </div>
    </div>
  )
}

function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => {
        const a = Math.random() * Math.PI * 2
        const r = 50 + Math.random() * 60
        return { i, dx: Math.round(Math.cos(a) * r), dy: Math.round(Math.sin(a) * r - 30), rot: Math.round(Math.random() * 540), delay: Math.random() * 0.15 }
      }),
    [],
  )
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  return (
    <div className="tk-confetti" aria-hidden="true">
      {bits.map(b => (
        <i key={b.i} className={`c${b.i % 4}`} style={{ ['--dx' as string]: `${b.dx}px`, ['--dy' as string]: `${b.dy}px`, ['--rot' as string]: `${b.rot}deg`, animationDelay: `${b.delay}s` }} />
      ))}
    </div>
  )
}
