import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { FRAME_SANDBOX, buildSrcDoc, classifyLink, embeddedPageIds, isDocPath, linkTitle, pageTitleFromHtml, parseAppMessage, stripClaudeRuntime } from './app-frame'

const PAGE = '<!doctype html><html><head><meta charset=utf8><title>Việc của Tân</title></head><body><p>hi</p></body></html>'

describe('buildSrcDoc', () => {
  it('injects the stand-in at the start of the head and leaves the doctype first', () => {
    const doc = buildSrcDoc(PAGE, 'page-1')
    expect(doc.startsWith('<!doctype html><html><head><script>')).toBe(true)
    expect(doc.indexOf('<script>')).toBeLessThan(doc.indexOf('<meta charset=utf8>'))
    expect(doc.endsWith('<p>hi</p></body></html>')).toBe(true)
    expect(doc).toContain('"page-1"')
    expect(doc.match(/<script>/g)).toHaveLength(1)
  })

  it('finds the head when it has attributes, or falls back to html, the doctype, or the very start', () => {
    expect(buildSrcDoc('<html><head lang="vi"><title>x</title></head></html>', 'p')).toMatch(/^<html><head lang="vi"><script>/)
    expect(buildSrcDoc('<html lang="vi"><body>x</body></html>', 'p')).toMatch(/^<html lang="vi"><script>/)
    expect(buildSrcDoc('<!DOCTYPE html>\n<body>x</body>', 'p')).toMatch(/^<!DOCTYPE html><script>/)
    expect(buildSrcDoc('<h1>just a fragment</h1>', 'p')).toMatch(/^<script>.*<\/script><h1>just a fragment<\/h1>$/s)
  })

  it('cuts out the claude.ai runtime when the page was saved with it, so the stand-in is the only window.claude', () => {
    const saved =
      '<!doctype html><html><head><!-- frame-runtime --><script>window.__FRAME_PREAMBLE={"v":1}</script><script>/* platform */ window.claude={use:()=>null}</script><!-- /frame-runtime --><meta charset=utf8></head><body>page</body></html>'
    const doc = buildSrcDoc(saved, 'p')
    expect(doc).not.toContain('__FRAME_PREAMBLE')
    expect(doc).not.toContain('platform')
    expect(doc).toContain('<meta charset=utf8></head><body>page</body></html>')
    expect(doc.match(/<script>/g)).toHaveLength(1)
    expect(stripClaudeRuntime('<p>nothing to cut</p>')).toBe('<p>nothing to cut</p>')
  })

  it('is not fooled by a page id that tries to close the script', () => {
    const doc = buildSrcDoc(PAGE, '</script><img src=x onerror=alert(1)>')
    expect(doc.match(/<\/script>/g)).toHaveLength(1)
    expect(doc).not.toContain('<img')
  })

  it('injects a script that runs on its own and defines window.claude (no outside references)', async () => {
    const doc = buildSrcDoc(PAGE, 'page-1')
    const code = /<script>([\s\S]*?)<\/script>/.exec(doc)![1]
    const sent: unknown[] = []
    const listeners: Array<(e: { source: unknown; data: unknown }) => void> = []
    const host = { postMessage: (m: unknown) => sent.push(m) }
    const win: Record<string, unknown> = {}
    // Only what a bare iframe document offers: nothing from this module's scope.
    vm.runInNewContext(code, {
      window: win,
      parent: host,
      addEventListener: (_: string, fn: (e: { source: unknown; data: unknown }) => void) => listeners.push(fn),
      setTimeout,
      JSON,
      Promise,
      Date,
      Math,
      Object,
      Array,
      TypeError,
      queueMicrotask,
    })
    expect(sent).toEqual([{ src: 'my-space-app', type: 'load', pageId: 'page-1' }])
    const claude = win.claude as { use: (n: string) => Promise<unknown> }
    // Messages from anywhere but the host window are ignored.
    listeners[0]({ source: {}, data: { src: 'my-space', type: 'loaded', docs: [] } })
    listeners[0]({ source: host, data: { src: 'my-space', type: 'loaded', docs: [{ path: 'tasks/a', data: { t: 1 } }] } })
    const db = (await claude.use('db')) as { doc: (p: string) => { get: () => Promise<{ data: () => unknown }> } }
    expect((await db.doc('tasks/a').get()).data()).toEqual({ t: 1 })
  })
})

describe('pageTitleFromHtml', () => {
  it('reads the title wherever it sits, decodes entities, and tidies spaces', () => {
    expect(pageTitleFromHtml(PAGE)).toBe('Việc của Tân')
    expect(pageTitleFromHtml('<body><title>  Cơm &amp; phở\n 2 </title></body>')).toBe('Cơm & phở 2')
    expect(pageTitleFromHtml('<TITLE>Upper</TITLE>')).toBe('Upper')
  })
  it('returns null when there is no usable title and caps a very long one', () => {
    expect(pageTitleFromHtml('<p>no title</p>')).toBeNull()
    expect(pageTitleFromHtml('<title>   </title>')).toBeNull()
    expect(pageTitleFromHtml(`<title>${'a'.repeat(200)}</title>`)).toHaveLength(80)
  })
})

describe('classifyLink', () => {
  it('accepts https links and local development addresses', () => {
    expect(classifyLink(' https://example.com/app ')).toEqual({ ok: true, url: 'https://example.com/app' })
    expect(classifyLink('http://localhost:3000/')).toEqual({ ok: true, url: 'http://localhost:3000/' })
    expect(classifyLink('http://127.0.0.1:8080')).toMatchObject({ ok: true })
  })
  it('refuses insecure, invalid and non-web links', () => {
    expect(classifyLink('http://example.com')).toEqual({ ok: false, reason: 'insecure' })
    expect(classifyLink('not a link')).toEqual({ ok: false, reason: 'invalid' })
    expect(classifyLink('')).toEqual({ ok: false, reason: 'invalid' })
    expect(classifyLink('javascript:alert(1)')).toEqual({ ok: false, reason: 'invalid' })
    expect(classifyLink('data:text/html,<p>x</p>')).toEqual({ ok: false, reason: 'invalid' })
    expect(classifyLink('file:///etc/passwd')).toEqual({ ok: false, reason: 'invalid' })
  })
  it('names Claude pages as their own case because claude.ai forbids being framed', () => {
    const artifact = 'https://claude.ai/artifact/4Ca7GXUA1ajczN5RpARKe9?sk=abc'
    expect(classifyLink(artifact)).toEqual({ ok: false, reason: 'claude' })
    expect(classifyLink('https://abc.claudeusercontent.com/x')).toEqual({ ok: false, reason: 'claude' })
    expect(classifyLink('https://foo.claude.site/x')).toEqual({ ok: false, reason: 'claude' })
    expect(classifyLink('https://notclaude.ai.example.com')).toMatchObject({ ok: true })
  })
  it('names a link page after its host', () => {
    expect(linkTitle('https://www.example.com/a/b')).toBe('example.com')
  })
})

describe('messages from the frame', () => {
  it('accepts exactly load, put and del with a valid document path', () => {
    expect(parseAppMessage({ src: 'my-space-app', type: 'load', pageId: 'p' })).toEqual({ type: 'load', pageId: 'p' })
    expect(parseAppMessage({ src: 'my-space-app', type: 'put', pageId: 'p', path: 'tasks/t1', data: { a: 1 } })).toEqual({ type: 'put', pageId: 'p', path: 'tasks/t1', data: { a: 1 } })
    expect(parseAppMessage({ src: 'my-space-app', type: 'del', pageId: 'p', path: 'a/b/c/d' })).toEqual({ type: 'del', pageId: 'p', path: 'a/b/c/d' })
  })
  it('drops everything else', () => {
    const ok = { src: 'my-space-app', pageId: 'p' }
    expect(parseAppMessage(null)).toBeNull()
    expect(parseAppMessage('load')).toBeNull()
    expect(parseAppMessage({ ...ok, src: 'other', type: 'load' })).toBeNull()
    expect(parseAppMessage({ src: 'my-space-app', type: 'load' })).toBeNull() // no page id
    expect(parseAppMessage({ ...ok, type: 'drop-tables' })).toBeNull()
    expect(parseAppMessage({ ...ok, type: 'put', path: 'tasks', data: {} })).toBeNull() // odd path = collection
    expect(parseAppMessage({ ...ok, type: 'put', path: 'tasks/t1', data: [] })).toBeNull()
    expect(parseAppMessage({ ...ok, type: 'put', path: 'tasks/t1' })).toBeNull()
    expect(parseAppMessage({ ...ok, type: 'del', path: '../x' })).toBeNull()
  })
  it('checks document paths like the store does', () => {
    expect(isDocPath('tasks/t1')).toBe(true)
    expect(isDocPath('boards/b1/columns/c2')).toBe(true)
    for (const bad of ['', 'tasks', 'tasks/t 1', 'a/../b', 'a/./b', 'a//b', 42, null, 'x/'.repeat(17) + 'y']) expect(isDocPath(bad)).toBe(false)
  })
})

describe('embeddedPageIds', () => {
  it('finds embeds at any depth and ignores everything else', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'hi' }] },
        { type: 'htmlEmbed', attrs: { pageId: 'a', height: 400 } },
        { type: 'callout', content: [{ type: 'htmlEmbed', attrs: { pageId: 'b' } }] },
        { type: 'htmlEmbed', attrs: { pageId: 'a' } },
        { type: 'htmlEmbed', attrs: { pageId: null } },
        { type: 'pageLink', attrs: { pageId: 'not-an-embed' } },
      ],
    }
    expect([...embeddedPageIds(doc)].sort()).toEqual(['a', 'b'])
    expect(embeddedPageIds(undefined).size).toBe(0)
  })
})

describe('sandbox', () => {
  it('never grants the same-origin right, which would let a page read My Space data', () => {
    const rights = FRAME_SANDBOX.split(' ')
    expect(rights).toContain('allow-scripts')
    expect(rights).not.toContain('allow-same-origin')
    expect(rights).not.toContain('allow-top-navigation')
  })
})
