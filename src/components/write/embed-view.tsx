'use client'

import { Download, ExternalLink, FileCode2, Globe, Maximize2, Minimize2, RefreshCw, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { db, isQuotaError } from '@/lib/db'
import { useI18n } from '@/lib/i18n'
import type { LocalPage } from '@/lib/models'
import { readHtmlFile } from '../embed/add-page-dialog'
import { HtmlFrame, LinkFrame } from '../embed/page-frame'
import '../embed/embed.css'

export const EMBED_MIN_HEIGHT = 160
export const EMBED_MAX_HEIGHT = 1600
export const EMBED_DEFAULT_HEIGHT = 480
const KEY_STEP = 24

export const clampEmbedHeight = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.min(EMBED_MAX_HEIGHT, Math.max(EMBED_MIN_HEIGHT, Math.round(n))) : EMBED_DEFAULT_HEIGHT
}

type Loaded = { state: 'loading' } | { state: 'ready'; page: LocalPage } | { state: 'missing' }

/**
 * The block that shows an embedded page inside a document. The page itself (HTML or link) lives in the `pages`
 * table; the block only keeps its id and the height the writer chose. An HTML page runs in the sandboxed frame
 * from ../embed/page-frame, so it cannot read the document around it.
 */
export function EmbedView({ node, selected, editor, updateAttributes, deleteNode }: NodeViewProps) {
  const { t } = useI18n()
  const pageId: string = node.attrs.pageId ?? ''
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [reload, setReload] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [live, setLive] = useState<number | null>(null)
  const [problem, setProblem] = useState('')
  const replaceInput = useRef<HTMLInputElement>(null)
  const height = live ?? clampEmbedHeight(node.attrs.height)

  useEffect(() => {
    let alive = true
    setLoaded({ state: 'loading' })
    db.pages
      .get(pageId)
      .then(page => alive && setLoaded(page ? { state: 'ready', page } : { state: 'missing' }))
      .catch(() => alive && setLoaded({ state: 'missing' }))
    return () => {
      alive = false
    }
  }, [pageId])

  // Esc leaves the expanded view.
  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  const saveFailed = useCallback(
    (error: unknown) => setProblem(isQuotaError(error) ? t('Browser storage is full. Download this page’s HTML before leaving.') : t('This change could not be saved.')),
    [t],
  )

  const page = loaded.state === 'ready' ? loaded.page : null
  const title = page?.title || node.attrs.title || t('Untitled page')

  const download = () => {
    if (!page?.html) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([page.html], { type: 'text/html' }))
    a.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'page'}.html`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const replaceHtml = async (file?: File) => {
    if (replaceInput.current) replaceInput.current.value = ''
    if (!file || !page) return
    const read = await readHtmlFile(file)
    if ('error' in read) return setProblem(read.error === 'large' ? t('That is too large (over 5 MB). A page this big is probably not what you meant.') : t('That does not look like an HTML file.'))
    try {
      await db.pages.update(page.id, { html: read.html, updatedAt: new Date().toISOString() })
      setLoaded({ state: 'ready', page: { ...page, html: read.html } })
      setReload(n => n + 1)
      setProblem('')
    } catch (error) {
      saveFailed(error)
    }
  }

  // Dragging the handle at the bottom edge sets the height; the frame ignores the pointer meanwhile.
  const [resizing, setResizing] = useState(false)
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const handle = e.currentTarget
    const startY = e.clientY
    const startHeight = height
    let latest = startHeight
    handle.setPointerCapture(e.pointerId)
    setResizing(true)
    const move = (ev: PointerEvent) => {
      latest = clampEmbedHeight(startHeight + ev.clientY - startY)
      setLive(latest)
    }
    const end = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      setResizing(false)
      setLive(null)
      updateAttributes({ height: latest })
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }
  const resizeByKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    updateAttributes({ height: clampEmbedHeight(height + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP)) })
  }

  const Icon = page?.kind === 'link' ? Globe : FileCode2

  return (
    <NodeViewWrapper
      className={`embed-block${selected ? ' selected' : ''}${expanded ? ' expanded' : ''}${resizing ? ' resizing' : ''}`}
      data-type="html-embed"
      contentEditable={false}
    >
      <div className="embed-bar">
        <div className="embed-name">
          <Icon size={15} />
          <span>{title}</span>
        </div>
        <div className="embed-actions">
          {page && (
            <button type="button" className="icon-button" onClick={() => setReload(n => n + 1)} title={t('Reload page')} aria-label={t('Reload page')}>
              <RefreshCw size={16} />
            </button>
          )}
          {page?.kind === 'html' && (
            <>
              <button type="button" className="icon-button" onClick={download} title={t('Download HTML')} aria-label={t('Download HTML')}>
                <Download size={16} />
              </button>
              <button type="button" className="icon-button" onClick={() => replaceInput.current?.click()} title={t('Replace the HTML')} aria-label={t('Replace the HTML')}>
                <Upload size={16} />
              </button>
              <input ref={replaceInput} className="sr-only" type="file" accept=".html,.htm,text/html" tabIndex={-1} onChange={e => void replaceHtml(e.target.files?.[0])} />
            </>
          )}
          {page?.kind === 'link' && (
            <a className="icon-button" href={page.url} target="_blank" rel="noreferrer" title={t('Open in new tab')} aria-label={t('Open in new tab')}>
              <ExternalLink size={16} />
            </a>
          )}
          <button
            type="button"
            className="icon-button"
            onClick={() => setExpanded(v => !v)}
            title={t(expanded ? 'Back to the page' : 'Fill the window')}
            aria-label={t(expanded ? 'Back to the page' : 'Fill the window')}
            aria-pressed={expanded}
          >
            {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
          <button
            type="button"
            className="icon-button danger"
            onClick={() => {
              deleteNode()
              // The button is gone with the block; keep the caret in the editor so Ctrl+Z can bring the block back.
              editor.commands.focus()
            }}
            title={t('Remove block')}
            aria-label={t('Remove block')}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="embed-stage" style={{ height: loaded.state === 'missing' ? EMBED_MIN_HEIGHT : height }}>
        {loaded.state === 'loading' && (
          <div className="embed-status">
            <div className="spinner" />
          </div>
        )}
        {loaded.state === 'missing' && (
          <div className="embed-status">
            <h2>{t('This page is no longer stored')}</h2>
            <p>{t('It was removed from this browser, for example by clearing site data. Remove this block, or embed the page again from the / menu.')}</p>
          </div>
        )}
        {page?.kind === 'html' && <HtmlFrame key={`${page.id}:${reload}`} page={page} onSaveError={saveFailed} />}
        {page?.kind === 'link' && <LinkFrame key={`${page.id}:${reload}`} page={page} onReload={() => setReload(n => n + 1)} />}
      </div>

      {problem && (
        <p className="embed-notice" role="alert">
          {problem}
        </p>
      )}

      <div
        className="embed-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('Resize the embedded page')}
        aria-valuemin={EMBED_MIN_HEIGHT}
        aria-valuemax={EMBED_MAX_HEIGHT}
        aria-valuenow={height}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={resizeByKey}
      />
    </NodeViewWrapper>
  )
}
