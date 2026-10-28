'use client'

import { FileCode2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { MAX_HTML_CHARS, classifyLink, linkTitle, pageTitleFromHtml } from '@/lib/app-frame'
import { useI18n } from '@/lib/i18n'
import { Modal } from '../modal'
import './embed.css'

export type NewPage = { kind: 'html'; title: string; html: string } | { kind: 'link'; title: string; url: string }

type Mode = 'file' | 'code' | 'link'

/** Reads an uploaded file as HTML, or says why it cannot be used. */
export async function readHtmlFile(file: File): Promise<{ html: string } | { error: 'large' | 'notHtml' }> {
  if (file.size > MAX_HTML_CHARS * 2) return { error: 'large' }
  const html = await file.text()
  if (html.length > MAX_HTML_CHARS) return { error: 'large' }
  if (!/<[a-z!][^>]*>/i.test(html)) return { error: 'notHtml' }
  return { html }
}

/** "Embed an HTML page": pick an .html file, paste HTML code, or give a link. */
export function AddPageDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (page: NewPage) => void }) {
  const { t } = useI18n()
  const [mode, setMode] = useState<Mode>('file')
  const [title, setTitle] = useState('')
  const [html, setHtml] = useState('')
  const [fileName, setFileName] = useState('')
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)

  const problem = (key: 'large' | 'notHtml' | 'invalid' | 'insecure' | 'claude' | 'empty') =>
    ({
      large: t('That is too large (over 5 MB). A page this big is probably not what you meant.'),
      notHtml: t('That does not look like an HTML file.'),
      invalid: t('That link is not valid. Paste the whole address, starting with https://'),
      insecure: t('Links must start with https://. Only localhost may use http://.'),
      claude: t('claude.ai pages cannot be shown inside another site. Download the page’s HTML from Claude and add it as a file instead.'),
      empty: t('Choose a file, paste HTML code, or paste a link first.'),
    })[key]

  const onFile = async (file?: File) => {
    if (!file) return
    const read = await readHtmlFile(file)
    if ('error' in read) {
      setError(problem(read.error))
      return
    }
    setError('')
    setHtml(read.html)
    setFileName(file.name)
  }

  const submit = () => {
    if (mode === 'link') {
      if (!link.trim()) return setError(problem('empty'))
      const check = classifyLink(link)
      if (!check.ok) return setError(problem(check.reason))
      return onAdd({ kind: 'link', title: title.trim() || linkTitle(check.url), url: check.url })
    }
    if (!html.trim()) return setError(problem('empty'))
    if (html.length > MAX_HTML_CHARS) return setError(problem('large'))
    const fromFile = fileName.replace(/\.html?$/i, '')
    onAdd({ kind: 'html', title: title.trim() || pageTitleFromHtml(html) || (mode === 'file' && fromFile) || t('Untitled page'), html })
  }

  const tabs: [Mode, string][] = [
    ['file', t('HTML file')],
    ['code', t('Paste HTML')],
    ['link', t('Link')],
  ]

  return (
    <Modal title={t('Embed an HTML page')} onClose={onClose}>
      <div className="embed-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => {
              setMode(id)
              setError('')
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'file' && (
        <div className="embed-field">
          <button type="button" className="button" onClick={() => picker.current?.click()} data-autofocus>
            <FileCode2 size={15} /> {fileName || t('Choose an .html file')}
          </button>
          <input ref={picker} className="sr-only" type="file" accept=".html,.htm,text/html" onChange={e => void onFile(e.target.files?.[0])} />
          <p className="muted embed-hint">{t('The page runs in a sandbox: it cannot read your documents or boards. Its own data is saved in this browser.')}</p>
        </div>
      )}

      {mode === 'code' && (
        <div className="embed-field">
          <textarea
            className="input embed-code"
            value={html}
            onChange={e => {
              setHtml(e.target.value)
              setFileName('')
            }}
            placeholder={t('Paste the page’s HTML code here')}
            aria-label={t('HTML code')}
            spellCheck={false}
            data-autofocus
          />
        </div>
      )}

      {mode === 'link' && (
        <div className="embed-field">
          <input
            className="input"
            value={link}
            onChange={e => setLink(e.target.value)}
            placeholder="https://"
            aria-label={t('Link')}
            inputMode="url"
            autoCapitalize="off"
            data-autofocus
            onKeyDown={e => e.key === 'Enter' && submit()}
          />
          <p className="muted embed-hint">{t('Shown as it is, so the site must allow being framed. Many do not; the page then offers to open in a new tab.')}</p>
        </div>
      )}

      <div className="embed-field">
        <input
          className="input"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder={t('Name (optional)')}
          aria-label={t('Name (optional)')}
          onKeyDown={e => e.key === 'Enter' && submit()}
        />
      </div>

      {error && (
        <p className="embed-error" role="alert">
          {error}
        </p>
      )}

      <div className="modal-footer">
        <button type="button" className="button" onClick={onClose}>
          {t('Cancel')}
        </button>
        <button type="button" className="button primary" onClick={submit}>
          {t('Embed')}
        </button>
      </div>
    </Modal>
  )
}
