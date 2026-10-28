'use client'

import { ExternalLink, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { deletePageDoc, listPageDocs, putPageDoc } from '@/lib/app-data'
import { FRAME_SANDBOX, buildSrcDoc, parseAppMessage } from '@/lib/app-frame'
import { useI18n } from '@/lib/i18n'
import type { LocalPage } from '@/lib/models'

/**
 * An embedded HTML page in a sandboxed frame. The frame has no same-origin right, so all it can do to My Space is
 * talk through postMessage: ask for its saved documents when it starts, and send each write to be saved. Only
 * messages from this exact frame and this page are acted on, and writes are queued so they land in order.
 */
export function HtmlFrame({ page, onSaveError }: { page: LocalPage; onSaveError: (error: unknown) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const srcDoc = useMemo(() => buildSrcDoc(page.html ?? '', page.id), [page.html, page.id])

  useEffect(() => {
    let queue: Promise<unknown> = Promise.resolve()
    const onMessage = (event: MessageEvent) => {
      const win = frame.current?.contentWindow
      if (!win || event.source !== win) return
      const message = parseAppMessage(event.data)
      if (!message || message.pageId !== page.id) return
      queue = queue
        .then(async () => {
          if (message.type === 'load') win.postMessage({ src: 'my-space', type: 'loaded', docs: await listPageDocs(page.id) }, '*')
          else if (message.type === 'put') await putPageDoc(page.id, message.path, message.data)
          else await deletePageDoc(page.id, message.path)
        })
        .catch(onSaveError)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [page.id, onSaveError])

  return (
    <iframe
      ref={frame}
      className="embed-frame ready"
      title={page.title}
      sandbox={FRAME_SANDBOX}
      srcDoc={srcDoc}
      allow="clipboard-write; fullscreen"
      referrerPolicy="no-referrer"
    />
  )
}

/** A link page: a plain frame onto another site, with the loading, timeout and "open in a new tab" fallback of Work mode. */
export function LinkFrame({ page, onReload }: { page: LocalPage; onReload: () => void }) {
  const { t } = useI18n()
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const timer = setTimeout(() => setState(s => (s === 'loading' ? 'error' : s)), 12000)
    return () => clearTimeout(timer)
  }, [])

  return (
    <>
      {state === 'loading' && (
        <div className="embed-status">
          <div className="spinner" />
          <h2>{t('Opening {title}…', { title: page.title })}</h2>
        </div>
      )}
      {state === 'error' && (
        <div className="embed-status error">
          <h2>{t('This page could not be embedded')}</h2>
          <p>{t('The host may block iframes, be offline, or be taking too long. Your safest option is to open the original workspace directly.')}</p>
          <div>
            <a className="button primary" href={page.url} target="_blank" rel="noreferrer">
              <ExternalLink size={15} /> {t('Open in new tab')}
            </a>
            <button className="button" onClick={onReload}>
              <RefreshCw size={15} /> {t('Try again')}
            </button>
          </div>
        </div>
      )}
      <iframe
        className={`embed-frame${state === 'ready' ? ' ready' : ''}`}
        title={page.title}
        src={page.url}
        allow="autoplay; encrypted-media; fullscreen; clipboard-write; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => setState('ready')}
      />
    </>
  )
}
