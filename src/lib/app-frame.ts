import type { JSONContent } from '@tiptap/core'
import { installClaudeShim } from './app-shim'

// Pure helpers for embedded pages: turn saved HTML into the document the sandboxed frame runs, name a page,
// check a link, validate what the frame sends back, and find which pages a document embeds. No DOM, so all of it is unit-tested.

/** Name of the editor block that embeds a stored page (see components/write/embed-node.ts). */
export const EMBED_NODE = 'htmlEmbed'

/** Ids of every page embedded anywhere in a document's content. */
export function embeddedPageIds(content: JSONContent | undefined, into: Set<string> = new Set()): Set<string> {
  if (!content) return into
  if (content.type === EMBED_NODE && typeof content.attrs?.pageId === 'string') into.add(content.attrs.pageId)
  for (const child of content.content ?? []) embeddedPageIds(child, into)
  return into
}

/** Largest HTML file accepted (characters). IndexedDB takes more, but a page this big is almost certainly a mistake. */
export const MAX_HTML_CHARS = 5_000_000

/** Frame permissions: scripts, forms, dialogs, downloads and popups, but never the same-origin right, so the page cannot touch My Space's own data. */
export const FRAME_SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads'

const bootstrap = (pageId: string) => {
  const id = JSON.stringify(pageId).replace(/</g, '\\u003c')
  return (
    '<script>(function(){var run=' +
    installClaudeShim.toString() +
    ';window.claude=run({pageId:' +
    id +
    ',post:function(m){parent.postMessage(m,"*")},listen:function(h){addEventListener("message",function(e){if(e.source===parent)h(e.data)})}})})()</script>'
  )
}

/**
 * A page saved straight from claude.ai can carry the platform's own runtime, fenced by `frame-runtime` comments.
 * Outside claude.ai that runtime has nobody to talk to and would replace our stand-in, so it is cut out.
 */
export const stripClaudeRuntime = (html: string): string => html.replace(/<!--\s*frame-runtime\s*-->[\s\S]*?<!--\s*\/frame-runtime\s*-->/gi, '')

/** The page's own HTML with the `window.claude` stand-in injected at the very start of its head (doctype untouched). */
export function buildSrcDoc(rawHtml: string, pageId: string): string {
  const html = stripClaudeRuntime(rawHtml)
  const tag = bootstrap(pageId)
  const after = (re: RegExp) => {
    const m = re.exec(html)
    return m ? html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length) : null
  }
  return after(/<head(\s[^>]*)?>/i) ?? after(/<html(\s[^>]*)?>/i) ?? after(/^\s*<!doctype[^>]*>/i) ?? tag + html
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' }

/** The page's `<title>` text, or null when there is none. */
export function pageTitleFromHtml(html: string): string | null {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const text = (m?.[1] ?? '').replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g, e => ENTITIES[e]).replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 80) : null
}

export type LinkCheck = { ok: true; url: string } | { ok: false; reason: 'invalid' | 'insecure' | 'claude' }

/**
 * Whether a link can be shown inside My Space. claude.ai pages forbid being framed by other sites, so they are
 * refused with their own reason (the HTML has to be exported and added as a file instead).
 */
export function classifyLink(raw: string): LinkCheck {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol === 'http:' && !local) return { ok: false, reason: 'insecure' }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'invalid' }
  if (/(^|\.)(claude\.ai|claude\.site|claudeusercontent\.com)$/i.test(u.hostname)) return { ok: false, reason: 'claude' }
  return { ok: true, url: u.toString() }
}

/** A short name for a link page: its host without "www.". */
export const linkTitle = (url: string): string => new URL(url).hostname.replace(/^www\./, '')

export type AppMessage =
  | { type: 'load'; pageId: string }
  | { type: 'put'; pageId: string; path: string; data: Record<string, unknown> }
  | { type: 'del'; pageId: string; path: string }

/** A document path: an even number of slash-separated segments of the characters the store allows. */
export function isDocPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > 1000) return false
  const segs = path.split('/')
  return segs.length % 2 === 0 && segs.length <= 16 && segs.every(s => /^[A-Za-z0-9_\-.~:@+]+$/.test(s) && s !== '.' && s !== '..' && s.length <= 200)
}

/** Validates a message from the frame. Anything that is not exactly one of the three known shapes is dropped. */
export function parseAppMessage(value: unknown): AppMessage | null {
  if (!value || typeof value !== 'object') return null
  const m = value as { src?: unknown; type?: unknown; pageId?: unknown; path?: unknown; data?: unknown }
  if (m.src !== 'my-space-app' || typeof m.pageId !== 'string') return null
  if (m.type === 'load') return { type: 'load', pageId: m.pageId }
  if (m.type === 'del' && isDocPath(m.path)) return { type: 'del', pageId: m.pageId, path: m.path }
  if (m.type === 'put' && isDocPath(m.path) && m.data && typeof m.data === 'object' && !Array.isArray(m.data)) {
    return { type: 'put', pageId: m.pageId, path: m.path, data: m.data as Record<string, unknown> }
  }
  return null
}
