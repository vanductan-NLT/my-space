// Thử nhanh bản đóng gói: mở từng chế độ với window.claude giả, chụp màn hình, in lỗi console.
//   node test/smoke.mjs [thư-mục-ảnh]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DIST = resolve(HERE, '../dist')
const ORIGIN = 'https://artifact.test'

const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.mp3': 'audio/mpeg', '.css': 'text/css' }
// Cùng khung trang mà claude.ai bọc quanh file khi đăng.
const page = () =>
  `<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style></head><body>${readFileSync(join(DIST, 'index.html'), 'utf8')}</body></html>`

const blobs = new Map()
export async function openApp({ width = 1280, height = 820, mobile = false, storage, seed } = {}) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, storageState: storage })
  // Dữ liệu "cloud" có sẵn (thử mở trên máy mới): nạp trước khi kho giả khởi động.
  if (seed)
    await ctx.addInitScript(db => {
      if (!sessionStorage.getItem('__seeded')) {
        localStorage.setItem('__mockdb', db)
        sessionStorage.setItem('__seeded', '1')
      }
    }, seed)
  await ctx.addInitScript({ path: join(HERE, 'mock-claude.js') })
  await ctx.exposeFunction('__putBlob', (id, b64, type) => void blobs.set(id, { body: Buffer.from(b64, 'base64'), type }))
  await ctx.route(`${ORIGIN}/**`, route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/' || url.pathname === '/index.html') return route.fulfill({ body: page(), contentType: 'text/html' })
    if (url.pathname.startsWith('/_blob/')) {
      const b = blobs.get(url.pathname.slice(7))
      return b ? route.fulfill({ body: b.body, contentType: b.type }) : route.fulfill({ status: 404 })
    }
    const file = join(DIST, decodeURIComponent(url.pathname))
    if (!file.startsWith(DIST) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' })
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] || 'application/octet-stream' })
  })
  // Như artifact thật: chặn mọi trang ngoài trừ Google Fonts.
  await ctx.route(/^https:\/\/(?!artifact\.test|fonts\.googleapis\.com|fonts\.gstatic\.com)/, route => route.abort())
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  p.on('console', m => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  return { browser, ctx, p, errors, ORIGIN }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const SHOTS = resolve(process.argv[2] || join(HERE, '../.shots'))
  mkdirSync(SHOTS, { recursive: true })
  const { browser, p, errors } = await openApp()
  await p.goto(`${ORIGIN}/#write`)
  await p.waitForSelector('.ProseMirror, .tiptap', { timeout: 20000 }).catch(() => {})
  await p.waitForTimeout(1500)
  await p.screenshot({ path: join(SHOTS, '1-write.png') })
  for (const mode of ['create', 'work', 'health', 'frame']) {
    await p.goto(`${ORIGIN}/#${mode}`)
    await p.waitForTimeout(mode === 'create' ? 4000 : 2500)
    await p.screenshot({ path: join(SHOTS, `${mode}.png`) })
  }
  const db = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('__mockdb') || '{}')))
  console.log('cloud docs:', db.length, db.slice(0, 12))
  console.log(errors.length ? errors.join('\n') : 'no errors')
  writeFileSync(join(SHOTS, 'errors.txt'), errors.join('\n'))
  await browser.close()
}
