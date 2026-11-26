// Đóng gói My Space + TanFlow + Sổ tập Tân thành một Claude artifact (trang chính + các file JS/phông/âm thanh).
//
//   node build.mjs            -> dist/
//
// Cần ba repo nằm cạnh nhau (hoặc chỉ đường bằng biến môi trường):
//   my-space/            (repo này; thư mục artifact/ nằm trong nó)
//   so-tap-tan/          SOTAP_DIR
//   tanflow/             TANFLOW_DIR
// và đã cài dependency trong cả ba repo lẫn thư mục artifact/.

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'

const HERE = dirname(fileURLToPath(import.meta.url))
const MS = resolve(HERE, '..')
const pick = (env, ...candidates) => {
  const found = [process.env[env], ...candidates].filter(Boolean).find(p => existsSync(join(p, 'package.json')))
  if (!found) throw new Error(`Không tìm thấy repo cho ${env}. Đặt biến môi trường ${env}=<đường dẫn>.`)
  return resolve(found)
}
const SOTAP = pick('SOTAP_DIR', resolve(MS, '../so-tap-tan'), resolve(MS, '../../so-tap-tan'))
const TANFLOW = pick('TANFLOW_DIR', resolve(MS, '../tanflow'), resolve(MS, '../vanductan-nlt/tanflow'))
const OUT = join(HERE, 'dist')
const TMP = join(HERE, '.build')
const SRC = join(HERE, 'src')
const MIN = !process.argv.includes('--dev')

rmSync(OUT, { recursive: true, force: true })
rmSync(TMP, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
mkdirSync(TMP, { recursive: true })

const inside = (file, dir) => file === dir || file.startsWith(dir + sep)
const log = (...a) => console.log('•', ...a)

// ---------------------------------------------------------------------------
// CSS: thu hẹp CSS của hai app con vào khung của chúng (.ms-sotap, .ms-tanflow) và chặn CSS của
// My Space lọt vào trong hai khung đó.
// ---------------------------------------------------------------------------

const ROOTISH = n => (n.type === 'pseudo' && (n.value === ':root' || n.value === ':host')) || (n.type === 'tag' && n.value.toLowerCase() === 'html')
const firstCompound = sel => {
  const out = []
  for (const n of sel.nodes) {
    if (n.type === 'combinator') break
    out.push(n)
  }
  return out
}

/** `.card` -> `.ms-x .card`; `:root[data-theme=dark]` -> `:root[data-theme=dark] .ms-x`; `body` -> `.ms-x`. */
function scopeSelector(selector, scope) {
  const cls = scope.slice(1)
  return selectorParser(root => {
    root.each(sel => {
      const first = firstCompound(sel)
      const hasRest = first.length < sel.nodes.length
      const host = first.find(n => n.type === 'pseudo' && n.value === ':host')
      if (host) {
        host.replaceWith(selectorParser.className({ value: cls }))
        return
      }
      if (first.some(ROOTISH)) {
        // Giữ phần :root/html (để vẫn đọc data-theme, lang trên <html>), áp phần còn lại vào khung:
        // ":root[data-theme=dark]" -> ":root[data-theme=dark] .ms-x", "html .a" -> "html .ms-x .a".
        const last = first[first.length - 1]
        const comb = selectorParser.combinator({ value: ' ' })
        sel.insertAfter(last, comb)
        sel.insertAfter(comb, selectorParser.className({ value: cls }))
        void hasRest
        return
      }
      const body = first.find(n => n.type === 'tag' && n.value.toLowerCase() === 'body')
      if (body) {
        body.replaceWith(selectorParser.className({ value: cls }))
        return
      }
      if (first.length === 1 && first[0].type === 'class' && first[0].value === 'dark') {
        sel.prepend(selectorParser.className({ value: cls }))
        return
      }
      sel.prepend(selectorParser.combinator({ value: ' ' }))
      sel.prepend(selectorParser.className({ value: cls }))
    })
  }).processSync(selector)
}

const GUARD = ':not(:where(.ms-sub, .ms-sub *))'
const LEGACY_PSEUDO_EL = new Set([':before', ':after', ':first-line', ':first-letter', ':selection', ':placeholder'])

/** Thêm :not(:where(.ms-sub, .ms-sub *)) vào phần cuối mỗi bộ chọn của My Space (không đổi độ ưu tiên). */
function guardSelector(selector) {
  return selectorParser(root => {
    root.each(sel => {
      const hasComb = sel.nodes.some(n => n.type === 'combinator')
      // :root, html, body không bao giờ nằm trong khung con: để nguyên.
      if (!hasComb && sel.nodes.some(n => ROOTISH(n) || (n.type === 'tag' && n.value.toLowerCase() === 'body'))) return
      if (sel.nodes.some(n => n.type === 'class' && /^(tl|tlui)-/.test(n.value))) return // tldraw: không trùng tên
      // Tìm phần cuối (sau combinator cuối cùng) và chèn trước pseudo-element đầu tiên.
      let start = 0
      sel.nodes.forEach((n, i) => {
        if (n.type === 'combinator') start = i + 1
      })
      let at = sel.nodes.length
      for (let i = start; i < sel.nodes.length; i++) {
        const n = sel.nodes[i]
        if (n.type === 'pseudo' && (n.value.startsWith('::') || LEGACY_PSEUDO_EL.has(n.value))) {
          at = i
          break
        }
      }
      const guard = selectorParser().astSync(GUARD).first.first
      if (at === sel.nodes.length) sel.append(guard)
      else sel.insertBefore(sel.nodes[at], guard)
    })
  }).processSync(selector)
}

const inKeyframes = node => {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return true
  return false
}

/** Truy vấn chỉ theo bề rộng -> truy vấn theo bề rộng khung (container query). */
function widthOnlyMedia(params) {
  const p = params.trim().replace(/^(only\s+)?screen\s+and\s+/i, '')
  const parts = p.split(/\s+and\s+/i)
  return parts.every(x => /^\(\s*((min|max)-width\s*:\s*[\d.]+[a-z]*|width\s*[<>]=?\s*[\d.]+[a-z]*|[\d.]+[a-z]*\s*[<>]=?\s*width)\s*\)$/i.test(x.trim())) ? p : null
}

function scopeCss(css, scope, from) {
  const prefix = scope.slice(1)
  const plugin = {
    postcssPlugin: 'ms-scope',
    Once(root) {
      const names = new Map()
      root.walkAtRules(/keyframes$/i, at => {
        const n = at.params.trim()
        names.set(n, `${prefix}-${n}`)
        at.params = `${prefix}-${n}`
      })
      root.walkDecls(/^(-webkit-)?animation(-name)?$/i, d => {
        d.value = d.value.replace(/(?<![\w-])[A-Za-z_][\w-]*/g, w => names.get(w) ?? w)
      })
      root.walkAtRules('media', at => {
        const w = widthOnlyMedia(at.params)
        if (w) {
          at.name = 'container'
          at.params = `${prefix} ${w}`
        }
      })
      root.walkDecls(d => {
        if (/\d(d|s|l)?vh\b/.test(d.value)) d.value = d.value.replace(/(-?\d*\.?\d+)(?:d|s|l)?vh\b/g, (_, n) => `calc(${n} * var(--ms-vh, 1vh))`)
      })
      root.walkRules(rule => {
        if (inKeyframes(rule)) return
        rule.selector = scopeSelector(rule.selector, scope)
      })
    },
  }
  return postcss([plugin]).process(css, { from }).css
}

function guardCss(css, from) {
  const plugin = {
    postcssPlugin: 'ms-guard',
    Once(root) {
      root.walkRules(rule => {
        if (inKeyframes(rule)) return
        rule.selector = guardSelector(rule.selector)
      })
    },
  }
  return postcss([plugin]).process(css, { from }).css
}

/** Tách các @import url(https://...) ra để đặt thành <link> trong trang. */
function splitExternalImports(css) {
  const links = []
  const rest = css.replace(/@import\s*(?:url\(\s*)?['"]?(https:\/\/[^'")\s;]+)['"]?\s*\)?\s*;?/g, (_, url) => {
    links.push(url)
    return ''
  })
  return { css: rest, links }
}

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] })

// --- Sổ tập Tân: Tailwind v4 ---
log('CSS Sổ tập Tân')
{
  const input = join(TMP, 'sotap-in.css')
  writeFileSync(input, `@import "${join(SOTAP, 'app/globals.css')}";\n@import "${join(SRC, 'sotap/ai.css')}";\n@source "${join(SRC, 'sotap')}";\n`)
  run(join(SOTAP, 'node_modules/.bin/tailwindcss'), ['-i', input, '-o', join(TMP, 'sotap-tw.css'), ...(MIN ? ['--minify'] : [])], SOTAP)
  let css = readFileSync(join(TMP, 'sotap-tw.css'), 'utf8')
  css = scopeCss(css, '.ms-sotap', join(TMP, 'sotap-tw.css'))
  writeFileSync(join(TMP, 'sotap.css'), css)
}

// --- TanFlow: Tailwind v3 ---
log('CSS TanFlow')
{
  const cfg = join(TMP, 'tanflow.tailwind.config.ts')
  writeFileSync(
    cfg,
    `import base from ${JSON.stringify(join(TANFLOW, 'tailwind.config.ts'))};\n` +
      `const abs = (g: string) => g.startsWith('./') ? ${JSON.stringify(TANFLOW + '/')} + g.slice(2) : g;\n` +
      `export default { ...base, content: [...(base.content as string[]).map(abs), ${JSON.stringify(join(SRC, 'tanflow') + '/**/*.{ts,tsx}')}] };\n`,
  )
  run(join(TANFLOW, 'node_modules/.bin/tailwindcss'), ['-c', cfg, '-i', join(TANFLOW, 'src/index.css'), '-o', join(TMP, 'tanflow-tw.css'), ...(MIN ? ['--minify'] : [])], TANFLOW)
  let css = readFileSync(join(TMP, 'tanflow-tw.css'), 'utf8')
  css = scopeCss(css, '.ms-tanflow', join(TMP, 'tanflow-tw.css'))
  writeFileSync(join(TMP, 'tanflow.css'), css)
}

// ---------------------------------------------------------------------------
// JS
// ---------------------------------------------------------------------------

const OVERRIDES = new Map(
  Object.entries({
    // Sổ tập Tân
    [join(SOTAP, 'components/DataProvider.tsx')]: 'sotap/DataProvider.tsx',
    [join(SOTAP, 'components/AppShell.tsx')]: 'sotap/AppShell.tsx',
    [join(SOTAP, 'components/tabs/PhotosTab.tsx')]: 'sotap/PhotosTab.tsx',
    [join(SOTAP, 'components/photos/PhotoImg.tsx')]: 'sotap/PhotoImg.tsx',
    [join(SOTAP, 'components/photos/photoSrc.ts')]: 'sotap/photoSrc.ts',
    [join(SOTAP, 'components/Prefs.tsx')]: 'sotap/Prefs.tsx',
    [join(SOTAP, 'components/tabs/TodayTab.tsx')]: 'sotap/TodayTab.tsx',
    [join(SOTAP, 'components/today/ExerciseLogPanel.tsx')]: 'sotap/ExerciseLogPanel.tsx',
    [join(SOTAP, 'components/tabs/ProgressTab.tsx')]: 'sotap/ProgressTab.tsx',
    // My Space
    [join(MS, 'src/components/work/work-workspace.tsx')]: 'myspace/work-workspace.tsx',
    [join(MS, 'src/components/health/health-workspace.tsx')]: 'myspace/health-workspace.tsx',
    [join(MS, 'src/components/settings-sheet.tsx')]: 'myspace/settings-sheet.tsx',
    [join(MS, 'src/components/create/tldraw-canvas.tsx')]: 'myspace/tldraw-canvas.tsx',
    [join(MS, 'src/components/app-shell.tsx')]: 'myspace/app-shell.tsx',
    // TanFlow
    [join(TANFLOW, 'src/hooks/useLocalStorage.ts')]: 'tanflow/useLocalStorage.ts',
    [join(TANFLOW, 'src/hooks/useTheme.ts')]: 'tanflow/useTheme.ts',
    [join(TANFLOW, 'src/hooks/useYouTubePlayer.ts')]: 'tanflow/useYouTubePlayer.ts',
    [join(TANFLOW, 'src/hooks/usePexelsVideo.ts')]: 'tanflow/usePexelsVideo.ts',
    [join(TANFLOW, 'src/components/YouTubePlayer.tsx')]: 'tanflow/YouTubePlayer.tsx',
    [join(TANFLOW, 'src/components/YouTubeVideoBackground.tsx')]: 'tanflow/Nothing.tsx',
    [join(TANFLOW, 'src/components/MiniMusicPlayer.tsx')]: 'tanflow/Nothing.tsx',
    [join(TANFLOW, 'src/components/PexelsSettings.tsx')]: 'tanflow/Nothing.tsx',
    [join(TANFLOW, 'src/components/ThemeToggle.tsx')]: 'tanflow/Nothing.tsx',
    [join(TANFLOW, 'src/components/LanguageToggle.tsx')]: 'tanflow/Nothing.tsx',
    [join(TANFLOW, 'src/integrations/supabase/client.ts')]: 'tanflow/supabase.ts',
  }).map(([k, v]) => [k, join(SRC, v)]),
)

const MS_TEXT = [
  ['Stored only in this browser. Back up now and then.', 'Saved to your Claude cloud. Download a backup from Settings now and then.'],
  ['Chỉ lưu trong trình duyệt này. Thỉnh thoảng hãy sao lưu nhé.', 'Đã lưu trên cloud của Claude. Thỉnh thoảng hãy tải bản sao lưu trong Cài đặt.'],
  ['Everything you write stays in this browser. Type “/” for blocks, or select text to format it.', 'Everything you write is saved to your Claude cloud. Type “/” for blocks, or select text to format it.'],
  ['Mọi thứ bạn viết đều nằm trong trình duyệt này. Gõ “/” để chèn khối, hoặc bôi đen chữ để định dạng.', 'Mọi thứ bạn viết được lưu trên cloud của Claude. Gõ “/” để chèn khối, hoặc bôi đen chữ để định dạng.'],
  ['Stored only in this browser. PNG and SVG export are in the canvas menu.', 'Saved to your Claude cloud. PNG and SVG export are in the canvas menu.'],
  ['Chỉ lưu trong trình duyệt này. Xuất PNG, SVG có trong menu của bảng vẽ.', 'Đã lưu trên cloud của Claude. Xuất PNG, SVG có trong menu của bảng vẽ.'],
  ['Its own data is saved in this browser.', 'Its own data is saved with your pages.'],
  ['Dữ liệu riêng của trang được lưu trong trình duyệt này.', 'Dữ liệu riêng của trang được lưu cùng các trang của bạn.'],
]

const ALIAS_ROOTS = { 'myspace/': join(MS, 'src') + '/', 'sotap/': SOTAP + '/', 'tanflow/': join(TANFLOW, 'src') + '/' }

/** Thư mục gốc của "@/" và của package npm, theo file đang import. */
function homeOf(importer) {
  if (inside(importer, join(SRC, 'sotap')) || inside(importer, SOTAP)) return { at: SOTAP, pkgs: SOTAP }
  if (inside(importer, join(SRC, 'tanflow')) || inside(importer, TANFLOW)) return { at: join(TANFLOW, 'src'), pkgs: TANFLOW }
  return { at: join(MS, 'src'), pkgs: MS }
}

const SHARED = /^(react|react-dom|scheduler)(\/.*)?$/
const msCss = []

const plugin = {
  name: 'my-space-artifact',
  setup(build) {
    // Đọc lại file đã đổi: đường dẫn tuyệt đối của file gốc -> file thay thế.
    const redirect = (path, importer) => {
      const o = OVERRIDES.get(path)
      return o && importer !== o ? o : path
    }

    build.onResolve({ filter: /.*/ }, async args => {
      if (args.pluginData === 'skip' || args.kind === 'entry-point') return
      const p = args.path
      const importer = args.importer

      if (p.endsWith('.css') && !p.startsWith('virtual:')) {
        const alias = Object.entries(ALIAS_ROOTS).find(([a]) => p.startsWith(a))
        const res = alias
          ? await build.resolve('./' + p.slice(alias[0].length), { resolveDir: alias[1], kind: args.kind, pluginData: 'skip' })
          : await build.resolve(p, { resolveDir: args.resolveDir, kind: args.kind, pluginData: 'skip' })
        if (res.errors.length) return { errors: res.errors }
        if (inside(importer, join(MS, 'src')) || inside(importer, join(SRC, 'myspace'))) msCss.push(res.path)
        return { path: res.path, namespace: 'empty-css' }
      }
      if (p === 'virtual:sotap-css' || p === 'virtual:tanflow-css') return { path: p, namespace: 'virtual' }
      if (p === 'next/navigation') return { path: join(SRC, 'shims/next-navigation.ts') }
      if (p === 'next/link') return { path: join(SRC, 'shims/next-link.tsx') }
      if (p === 'next/dynamic') return { path: join(SRC, 'shims/next-dynamic.tsx') }
      if (p === '@radix-ui/react-portal' && inside(importer, TANFLOW)) return { path: join(SRC, 'shims/radix-portal.tsx') }
      if (p === 'real:@radix-ui/react-portal') {
        const res = await build.resolve('@radix-ui/react-portal', { resolveDir: TANFLOW, kind: args.kind, pluginData: 'skip' })
        return { path: res.path }
      }
      if (SHARED.test(p)) {
        const res = await build.resolve(p, { resolveDir: MS, kind: args.kind, pluginData: 'skip' })
        return { path: res.path }
      }
      for (const [alias, root] of Object.entries(ALIAS_ROOTS)) {
        if (p.startsWith(alias)) {
          const res = await build.resolve('./' + p.slice(alias.length), { resolveDir: root, kind: args.kind, pluginData: 'skip' })
          if (res.errors.length) return { errors: res.errors }
          return { path: redirect(res.path, importer) }
        }
      }
      const home = homeOf(importer)
      if (p.startsWith('@/')) {
        const res = await build.resolve('./' + p.slice(2), { resolveDir: home.at, kind: args.kind, pluginData: 'skip' })
        if (res.errors.length) return { errors: res.errors }
        return { path: redirect(res.path, importer) }
      }
      const bare = !p.startsWith('.') && !p.startsWith('/')
      const fromOverride = inside(importer, SRC)
      let res = await build.resolve(p, { resolveDir: bare && fromOverride ? home.pkgs : args.resolveDir, kind: args.kind, pluginData: 'skip' })
      if (res.errors.length && bare && fromOverride) res = await build.resolve(p, { resolveDir: args.resolveDir, kind: args.kind, pluginData: 'skip' })
      if (res.errors.length) return { errors: res.errors }
      if (res.external) return
      return { path: redirect(res.path, importer), sideEffects: res.sideEffects }
    })

    build.onLoad({ filter: /.*/, namespace: 'empty-css' }, () => ({ contents: '', loader: 'js' }))
    build.onLoad({ filter: /.*/, namespace: 'virtual' }, args => ({
      contents: `export default ${JSON.stringify(readFileSync(join(TMP, args.path === 'virtual:sotap-css' ? 'sotap.css' : 'tanflow.css'), 'utf8'))}`,
      loader: 'js',
    }))
    // My Space: câu "chỉ lưu trong trình duyệt này" không còn đúng (giờ lưu trên cloud của Claude).
    // TanFlow gọi file ở gốc máy chủ (/sounds/..., /favicon.png): đổi thành đường dẫn cạnh trang.
    build.onLoad({ filter: /\.(ts|tsx)$/ }, args => {
      if (inside(args.path, join(MS, 'src'))) {
        let src = readFileSync(args.path, 'utf8')
        let changed = false
        for (const [from, to] of MS_TEXT) if (src.includes(from)) (src = src.replaceAll(from, to)), (changed = true)
        return changed ? { contents: src, loader: args.path.endsWith('x') ? 'tsx' : 'ts' } : undefined
      }
      if (!inside(args.path, join(TANFLOW, 'src'))) return
      let src = readFileSync(args.path, 'utf8')
      src = src.replaceAll("'/sounds/", "'./sounds/").replaceAll('"/favicon.png"', '"./tanflow-icon.png"').replaceAll("'/favicon.png'", "'./tanflow-icon.png'")
      return { contents: src, loader: args.path.endsWith('x') ? 'tsx' : 'ts' }
    })
  },
}

log('JS')
const result = await esbuild.build({
  entryPoints: { app: join(SRC, 'main.tsx') },
  bundle: true,
  format: 'esm',
  splitting: true,
  outdir: OUT,
  entryNames: '[name]',
  chunkNames: 'c/[name]-[hash]',
  assetNames: 'a/[name]-[hash]',
  minify: MIN,
  sourcemap: false,
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  loader: { '.png': 'file', '.svg': 'file', '.woff2': 'file', '.woff': 'file', '.mp3': 'file' },
  define: {
    'process.env.NODE_ENV': '"production"',
    'process.env.NEXT_PUBLIC_TLDRAW_LICENSE_KEY': 'undefined',
    'process.env.NEXT_PUBLIC_TANFLOW_URL': '""',
    'process.env.NEXT_PUBLIC_EXERCISE_URL': '""',
    'import.meta.env.VITE_YOUTUBE_API_KEY': '""',
    'import.meta.env.VITE_SUPABASE_URL': '""',
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '""',
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true',
    'import.meta.env.MODE': '"production"',
    global: 'globalThis',
  },
  plugins: [plugin],
})
writeFileSync(join(TMP, 'meta.json'), JSON.stringify(result.metafile))

// --- CSS của My Space (cùng thứ tự import với app gốc; globals.css trước) ---
log('CSS My Space')
{
  const ordered = [join(MS, 'src/app/globals.css'), ...new Set(msCss)]
  const entry = join(TMP, 'myspace-in.css')
  writeFileSync(entry, [...new Set(ordered)].map(f => `@import ${JSON.stringify(f)};`).join('\n'))
  await esbuild.build({
    entryPoints: { myspace: entry },
    bundle: true,
    outdir: TMP,
    assetNames: 'a/[name]-[hash]',
    minify: MIN,
    logLevel: 'warning',
    loader: { '.woff2': 'file', '.woff': 'file', '.png': 'file', '.svg': 'file', '.ttf': 'file' },
    external: ['https://*'],
  })
  if (existsSync(join(TMP, 'a'))) cpSync(join(TMP, 'a'), join(OUT, 'a'), { recursive: true })
}
const { css: msCssText, links } = splitExternalImports(readFileSync(join(TMP, 'myspace.css'), 'utf8'))

/** Phông chữ: chỉ giữ woff2 và bộ chữ Latin, Latin mở rộng, tiếng Việt (bớt hơn trăm file). */
function trimFonts(css) {
  const KEEP = /(latin|vietnamese)/
  return postcss([
    {
      postcssPlugin: 'ms-fonts',
      AtRule: {
        'font-face'(at) {
          let src = ''
          at.walkDecls('src', d => {
            src = d.value
            const parts = d.value.split(/,(?![^(]*\))/).filter(x => !/format\(\s*["']?woff["']?\s*\)/.test(x))
            if (parts.length) d.value = parts.join(',')
          })
          const file = /url\(([^)]+)\)/.exec(src)?.[1] ?? ''
          if (/a\/[^/]*-(cyrillic|greek|hebrew|math|symbols|devanagari|arabic)/.test(file) && !KEEP.test(file.split('/').pop().replace(/-(cyrillic|greek)(-ext)?/, ''))) at.remove()
        },
      },
    },
  ]).process(css, { from: undefined }).css
}
const guarded = guardCss(trimFonts(msCssText), join(TMP, 'myspace.css'))
// Xoá file phông không còn được dùng.
for (const f of existsSync(join(OUT, 'a')) ? readdirSync(join(OUT, 'a')) : []) {
  if (/\.(woff2?|ttf)$/.test(f) && !guarded.includes(f)) rmSync(join(OUT, 'a', f))
}

// --- tài nguyên tĩnh ---
log('Tài nguyên')
{
  const assets = join(HERE, 'node_modules/@tldraw/assets')
  const to = join(OUT, 'tldraw')
  cpSync(join(assets, 'fonts'), join(to, 'fonts'), { recursive: true })
  mkdirSync(join(to, 'icons/icon'), { recursive: true })
  cpSync(join(assets, 'icons/icon/0_merged.svg'), join(to, 'icons/icon/0_merged.svg'))
  mkdirSync(join(to, 'translations'), { recursive: true })
  for (const f of ['en.json', 'vi.json', 'languages.json', 'main.json']) cpSync(join(assets, 'translations', f), join(to, 'translations', f))
  cpSync(join(assets, 'embed-icons'), join(to, 'embed-icons'), { recursive: true })
  mkdirSync(join(OUT, 'sounds'), { recursive: true })
  cpSync(join(TANFLOW, 'public/sounds/temple-bell.mp3'), join(OUT, 'sounds/temple-bell.mp3'))
  cpSync(join(TANFLOW, 'public/favicon.png'), join(OUT, 'tanflow-icon.png'))
}

// --- trang chính ---
log('Trang')
{
  const tpl = readFileSync(join(SRC, 'index.template.html'), 'utf8')
  const boot = readFileSync(join(SRC, 'boot.css'), 'utf8')
  const fontLinks = [
    ...links,
    'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap',
    'https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&family=Manrope:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&display=swap',
  ]
    .map(u => `<link rel="stylesheet" href="${u.replaceAll('&', '&amp;')}">`)
    .join('\n')
  const html = tpl
    .replace('<!--FONTS-->', fontLinks)
    .replace('/*STYLE*/', () => `${boot}\n${guarded}`.replaceAll('</style', '<\\/style'))
  writeFileSync(join(OUT, 'index.html'), html)
}

// --- tổng kết ---
const files = []
const walk = d => {
  for (const f of readdirSync(d)) {
    const p = join(d, f)
    if (statSync(p).isDirectory()) walk(p)
    else files.push(p)
  }
}
walk(OUT)
const total = files.reduce((n, f) => n + statSync(f).size, 0)
writeFileSync(join(OUT, 'files.json'), JSON.stringify(files.map(f => relative(OUT, f)).filter(f => f !== 'index.html' && f !== 'files.json').sort(), null, 1))
log(`Xong: ${files.length} file, ${(total / 1024 / 1024).toFixed(2)} MB, trang chính ${(statSync(join(OUT, 'index.html')).size / 1024).toFixed(0)} KB`)
