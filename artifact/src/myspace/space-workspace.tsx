import { ArrowLeft, ArrowRight, Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { db } from 'myspace/lib/db'
import { useI18n } from 'myspace/lib/i18n'
import { newDocument, type LocalDocument } from 'myspace/lib/models'
import { Modal } from 'myspace/components/modal'
import { navigate } from '../shims/next-navigation'
import { ICONS, TileIcon } from './space-icons'
import { saveConfig, uid, useSpaceConfig, type Group, type SpaceConfig, type Tile, type TileColor, type TileKind } from './space-store'
import './space.css'

// Không gian: màn hình chính kiểu N-Space. Mỗi ô mở một chế độ có sẵn, một trang Viết riêng
// ("không gian" mới) hoặc một trang web. Bấm "Sửa" để thêm, đổi, chuyển chỗ, xoá ô và nhóm.

const COLORS: TileColor[] = ['mint', 'blue', 'violet', 'amber', 'rose', 'teal', 'slate']
const MODES: { path: string; vi: string; en: string }[] = [
  { path: '/tasks', vi: 'Việc', en: 'Tasks' },
  { path: '/write', vi: 'Viết', en: 'Write' },
  { path: '/create', vi: 'Vẽ', en: 'Create' },
  { path: '/work', vi: 'TanFlow', en: 'TanFlow' },
  { path: '/frame', vi: 'Khung ảnh', en: 'Frame' },
  { path: '/health', vi: 'Sổ tập', en: 'Workout log' },
]

function greeting(vi: boolean, name: string) {
  const h = new Date().getHours()
  const part = vi ? (h < 11 ? 'buổi sáng' : h < 13 ? 'buổi trưa' : h < 18 ? 'buổi chiều' : 'buổi tối') : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
  return vi ? `Chào ${part}, ${name}` : `Good ${part}, ${name}`
}

function openTile(t: Tile) {
  if (t.kind === 'mode') navigate(t.target)
  else if (t.kind === 'page') {
    try {
      localStorage.setItem('my-space:last-document', t.target)
    } catch {
      /* bỏ qua */
    }
    navigate('/write')
  }
}

function update(cfg: SpaceConfig, fn: (groups: Group[]) => Group[]) {
  saveConfig({ ...cfg, groups: fn(cfg.groups.map(g => ({ ...g, tiles: [...g.tiles] }))) })
}

export default function SpaceWorkspace() {
  const cfg = useSpaceConfig()
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(false)
  const [editor, setEditor] = useState<{ groupId: string; tile?: Tile } | null>(null)

  const query = q.trim().toLowerCase()
  const found = useMemo(
    () => (query ? cfg.groups.flatMap(g => g.tiles).filter(t => `${t.title} ${t.subtitle ?? ''}`.toLowerCase().includes(query)) : []),
    [cfg, query],
  )

  const move = (groupId: string, index: number, step: number) =>
    update(cfg, groups =>
      groups.map(g => {
        if (g.id !== groupId) return g
        const to = index + step
        if (to < 0 || to >= g.tiles.length) return g
        const tiles = [...g.tiles]
        ;[tiles[index], tiles[to]] = [tiles[to], tiles[index]]
        return { ...g, tiles }
      }),
    )

  const tileView = (t: Tile, groupId: string, index: number, count: number) => {
    const body = (
      <>
        <span className="sp-icon" data-color={t.color}>
          <TileIcon name={t.icon} />
        </span>
        <span className="sp-title">{t.title}</span>
        {t.subtitle && <span className="sp-sub">{t.subtitle}</span>}
      </>
    )
    return (
      <div className="sp-cell" key={t.id}>
        {t.kind === 'link' && !editing ? (
          <a className="sp-tile" href={t.target} target="_blank" rel="noopener noreferrer" title={t.target}>
            {body}
          </a>
        ) : (
          <button type="button" className="sp-tile" onClick={() => (editing ? setEditor({ groupId, tile: t }) : openTile(t))} title={editing ? (vi ? 'Sửa ô này' : 'Edit this tile') : undefined}>
            {body}
          </button>
        )}
        {editing && (
          <div className="sp-tools">
            <button type="button" aria-label={vi ? 'Chuyển sang trái' : 'Move left'} disabled={index === 0} onClick={() => move(groupId, index, -1)}>
              <ArrowLeft size={14} />
            </button>
            <button type="button" aria-label={vi ? 'Sửa' : 'Edit'} onClick={() => setEditor({ groupId, tile: t })}>
              <Pencil size={14} />
            </button>
            <button type="button" aria-label={vi ? 'Chuyển sang phải' : 'Move right'} disabled={index === count - 1} onClick={() => move(groupId, index, 1)}>
              <ArrowRight size={14} />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="sp">
      <div className="sp-inner">
        <header className="sp-head">
          <div className="sp-head-row">
            <div>
              <h1>{greeting(vi, cfg.name || 'bạn')}</h1>
              <p className="sp-lead">{vi ? 'Không gian của bạn: chọn nơi muốn đến.' : 'Your space: pick where to go.'}</p>
            </div>
            <button type="button" className={`button sp-edit ${editing ? 'primary' : ''}`} onClick={() => setEditing(v => !v)} aria-pressed={editing}>
              {editing ? <Check size={15} /> : <Pencil size={15} />}
              <span>{editing ? (vi ? 'Xong' : 'Done') : vi ? 'Sửa' : 'Edit'}</span>
            </button>
          </div>
          <label className="sp-search">
            <Search size={16} aria-hidden="true" />
            <input id="space-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={vi ? 'Tìm không gian… (vd: việc, tập)' : 'Find a space… (e.g. tasks)'} />
          </label>
          {editing && (
            <label className="sp-name">
              <span>{vi ? 'Tên trong lời chào' : 'Name in the greeting'}</span>
              <input id="space-name" value={cfg.name} maxLength={30} onChange={e => saveConfig({ ...cfg, name: e.target.value })} />
            </label>
          )}
        </header>

        {query ? (
          <section className="sp-group">
            <h2 className="sp-eyebrow">{vi ? `Kết quả (${found.length})` : `Results (${found.length})`}</h2>
            {found.length ? (
              <div className="sp-grid">{found.map(t => tileView(t, '', 0, 1))}</div>
            ) : (
              <p className="sp-empty">{vi ? 'Không có ô nào khớp.' : 'Nothing matches.'}</p>
            )}
          </section>
        ) : (
          cfg.groups.map(g => (
            <section className="sp-group" key={g.id}>
              {editing ? (
                <div className="sp-group-edit">
                  <input
                    id={`group-${g.id}`}
                    aria-label={vi ? 'Tên nhóm' : 'Group name'}
                    value={g.title}
                    onChange={e => update(cfg, groups => groups.map(x => (x.id === g.id ? { ...x, title: e.target.value } : x)))}
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={vi ? 'Xoá nhóm' : 'Delete group'}
                    title={g.tiles.length ? (vi ? 'Chuyển hết ô ra khỏi nhóm trước khi xoá' : 'Move the tiles out first') : undefined}
                    disabled={g.tiles.length > 0}
                    onClick={() => update(cfg, groups => groups.filter(x => x.id !== g.id))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ) : (
                <h2 className="sp-eyebrow">{g.title}</h2>
              )}
              <div className="sp-grid">
                {g.tiles.map((t, i) => tileView(t, g.id, i, g.tiles.length))}
                {editing && (
                  <div className="sp-cell">
                    <button type="button" className="sp-tile sp-add" onClick={() => setEditor({ groupId: g.id })}>
                      <span className="sp-icon">
                        <Plus size={24} />
                      </span>
                      <span className="sp-title">{vi ? 'Thêm ô' : 'Add tile'}</span>
                    </button>
                  </div>
                )}
              </div>
              {!editing && g.tiles.length === 0 && (
                <p className="sp-empty">{vi ? 'Nhóm này chưa có ô nào. Bấm “Sửa” ở trên để thêm.' : 'No tiles yet. Press “Edit” above to add one.'}</p>
              )}
            </section>
          ))
        )}

        {editing && !query && (
          <button type="button" className="button sp-new-group" onClick={() => update(cfg, groups => [...groups, { id: uid(), title: vi ? 'Nhóm mới' : 'New group', tiles: [] }])}>
            <Plus size={15} />
            <span>{vi ? 'Thêm nhóm' : 'Add group'}</span>
          </button>
        )}
      </div>
      {editor && <TileEditor cfg={cfg} groupId={editor.groupId} tile={editor.tile} onClose={() => setEditor(null)} />}
    </div>
  )
}

function TileEditor({ cfg, groupId, tile, onClose }: { cfg: SpaceConfig; groupId: string; tile?: Tile; onClose: () => void }) {
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const [kind, setKind] = useState<TileKind>(tile?.kind ?? 'page')
  const [title, setTitle] = useState(tile?.title ?? '')
  const [subtitle, setSubtitle] = useState(tile?.subtitle ?? '')
  const [icon, setIcon] = useState(tile?.icon ?? 'Sparkles')
  const [color, setColor] = useState<TileColor>(tile?.color ?? 'mint')
  const [group, setGroup] = useState(groupId || cfg.groups.find(g => g.tiles.some(t => t.id === tile?.id))?.id || cfg.groups[0]?.id)
  const [url, setUrl] = useState(tile?.kind === 'link' ? tile.target : '')
  const [mode, setMode] = useState(tile?.kind === 'mode' ? tile.target : '/tasks')
  const [page, setPage] = useState(tile?.kind === 'page' ? tile.target : '__new')
  const [pages, setPages] = useState<LocalDocument[]>([])
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    void db.documents.toArray().then(all => setPages(all.filter(d => !d.deletedAt).sort((a, b) => a.title.localeCompare(b.title))))
  }, [])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const name = title.trim()
    if (!name) return setError(vi ? 'Đặt tên cho ô.' : 'Give the tile a name.')
    let target = ''
    if (kind === 'link') {
      const u = url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}`
      try {
        const parsed = new URL(u)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error()
        target = parsed.href
      } catch {
        return setError(vi ? 'Địa chỉ web chưa đúng, ví dụ https://space.nquoc.vn' : 'That web address is not valid, e.g. https://example.com')
      }
    } else if (kind === 'mode') target = mode
    else if (page === '__new') {
      const doc = newDocument(name)
      await db.documents.put(doc)
      target = doc.id
    } else target = page
    const next: Tile = { id: tile?.id ?? uid(), kind, title: name, subtitle: subtitle.trim() || undefined, icon, color, target }
    update(cfg, groups =>
      groups.map(g => {
        const without = g.tiles.filter(t => t.id !== next.id)
        if (g.id !== group) return { ...g, tiles: without }
        const at = g.tiles.findIndex(t => t.id === next.id)
        if (at >= 0) {
          const tiles = [...g.tiles]
          tiles[at] = next
          return { ...g, tiles }
        }
        return { ...g, tiles: [...without, next] }
      }),
    )
    onClose()
  }

  const remove = () => {
    if (!tile) return
    update(cfg, groups => groups.map(g => ({ ...g, tiles: g.tiles.filter(t => t.id !== tile.id) })))
    onClose()
  }

  const kinds: { value: TileKind; vi: string; en: string }[] = [
    { value: 'page', vi: 'Không gian mới', en: 'New space' },
    { value: 'link', vi: 'Liên kết web', en: 'Web link' },
    { value: 'mode', vi: 'Chế độ có sẵn', en: 'Built-in mode' },
  ]

  return (
    <Modal title={tile ? (vi ? 'Sửa ô' : 'Edit tile') : vi ? 'Thêm ô' : 'Add tile'} onClose={onClose}>
      <form className="sp-form" onSubmit={e => void save(e)}>
        <div className="segmented" role="group" aria-label={vi ? 'Loại ô' : 'Tile type'}>
          {kinds.map(k => (
            <button key={k.value} type="button" aria-pressed={kind === k.value} onClick={() => setKind(k.value)}>
              {vi ? k.vi : k.en}
            </button>
          ))}
        </div>

        <div className="sp-preview">
          <span className="sp-icon" data-color={color}>
            <TileIcon name={icon} />
          </span>
          <div>
            <strong>{title || (vi ? 'Tên ô' : 'Tile name')}</strong>
            <small>{subtitle || (vi ? 'mô tả ngắn' : 'short description')}</small>
          </div>
        </div>

        <label className="sp-field">
          <span>{vi ? 'Tên' : 'Name'}</span>
          <input id="tile-title" data-autofocus value={title} maxLength={40} onChange={e => setTitle(e.target.value)} placeholder={vi ? 'Ví dụ: N-Task, Học IELTS, Dự án' : 'e.g. Reading list'} />
        </label>
        <label className="sp-field">
          <span>{vi ? 'Mô tả ngắn (tuỳ chọn)' : 'Short description (optional)'}</span>
          <input id="tile-subtitle" value={subtitle} maxLength={40} onChange={e => setSubtitle(e.target.value)} placeholder={vi ? 'đầu việc, báo cáo…' : 'notes, reports…'} />
        </label>

        {kind === 'link' && (
          <label className="sp-field">
            <span>{vi ? 'Địa chỉ web' : 'Web address'}</span>
            <input id="tile-url" inputMode="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://space.nquoc.vn" />
            <small>{vi ? 'Mở ở tab mới (artifact không nhúng được trang khác).' : 'Opens in a new tab (artifacts cannot embed other sites).'}</small>
          </label>
        )}
        {kind === 'mode' && (
          <label className="sp-field">
            <span>{vi ? 'Mở chế độ' : 'Opens'}</span>
            <select id="tile-mode" value={mode} onChange={e => setMode(e.target.value)}>
              {MODES.map(m => (
                <option key={m.path} value={m.path}>
                  {vi ? m.vi : m.en}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'page' && (
          <label className="sp-field">
            <span>{vi ? 'Trang Viết của không gian này' : 'Write page for this space'}</span>
            <select id="tile-page" value={page} onChange={e => setPage(e.target.value)}>
              <option value="__new">{vi ? '+ Tạo trang mới cùng tên' : '+ Create a new page with this name'}</option>
              {pages.map(p => (
                <option key={p.id} value={p.id}>
                  {p.title || (vi ? 'Không tên' : 'Untitled')}
                </option>
              ))}
            </select>
            <small>{vi ? 'Bấm vào ô là mở trang này trong Viết; ở đó thêm trang con, bảng, danh sách…' : 'The tile opens this page in Write, where you can add sub-pages, tables, lists…'}</small>
          </label>
        )}

        <div className="sp-field">
          <span>{vi ? 'Biểu tượng' : 'Icon'}</span>
          <div className="sp-icon-grid" role="group" aria-label={vi ? 'Biểu tượng' : 'Icon'}>
            {Object.keys(ICONS).map(n => (
              <button key={n} type="button" aria-label={n} aria-pressed={icon === n} onClick={() => setIcon(n)}>
                <TileIcon name={n} size={18} />
              </button>
            ))}
          </div>
        </div>
        <div className="sp-field">
          <span>{vi ? 'Màu' : 'Colour'}</span>
          <div className="sp-colors" role="group" aria-label={vi ? 'Màu' : 'Colour'}>
            {COLORS.map(c => (
              <button key={c} type="button" className="sp-icon" data-color={c} aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)}>
                {color === c && <Check size={16} />}
              </button>
            ))}
          </div>
        </div>
        {cfg.groups.length > 1 && (
          <label className="sp-field">
            <span>{vi ? 'Nằm trong nhóm' : 'Group'}</span>
            <select id="tile-group" value={group} onChange={e => setGroup(e.target.value)}>
              {cfg.groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && (
          <p className="sp-error" role="alert">
            {error}
          </p>
        )}
        <div className="sp-actions">
          {tile &&
            (confirmDelete ? (
              <>
                <button type="button" className="button danger" onClick={remove}>
                  <Trash2 size={15} /> {vi ? 'Xoá hẳn ô' : 'Delete tile'}
                </button>
                <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                  <X size={15} /> {vi ? 'Thôi' : 'Keep'}
                </button>
              </>
            ) : (
              <button type="button" className="button" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={15} /> {vi ? 'Xoá ô' : 'Delete'}
              </button>
            ))}
          <span className="sp-spacer" />
          <button type="submit" className="button primary">
            {tile ? (vi ? 'Lưu' : 'Save') : vi ? 'Thêm' : 'Add'}
          </button>
        </div>
        {tile?.kind === 'page' && confirmDelete && (
          <p className="sp-hint">{vi ? 'Chỉ xoá ô; trang Viết vẫn còn.' : 'Only the tile is removed; the page stays in Write.'}</p>
        )}
      </form>
    </Modal>
  )
}
