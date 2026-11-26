import { useMemo, useSyncExternalStore } from 'react'

// Thay cho next/navigation: điều hướng bằng #hash vì artifact chỉ giữ được phần #tên trên địa chỉ.
// "/write" <-> "#write". Không có hash thì về chế độ mở lần trước (hoặc Write).

export const MODES = ['/space', '/tasks', '/write', '/create', '/work', '/frame', '/health'] as const

function lastMode(): string {
  try {
    const m = localStorage.getItem('my-space:last-mode')
    if (m && (MODES as readonly string[]).includes(m)) return m
  } catch {
    /* bỏ qua */
  }
  return '/space'
}

export function currentPath(): string {
  const h = location.hash.replace(/^#\/?/, '')
  const p = `/${h}`
  return (MODES as readonly string[]).includes(p) ? p : lastMode()
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function navigate(href: string, replace = false) {
  const hash = `#${href.replace(/^\/+/, '')}`
  if (location.hash === hash) return
  if (replace) {
    history.replaceState(null, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else location.hash = hash
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, currentPath, () => '/space')
}

export function useRouter() {
  return useMemo(
    () => ({
      push: (href: string) => navigate(href),
      replace: (href: string) => navigate(href, true),
      back: () => history.back(),
      forward: () => history.forward(),
      refresh: () => {},
      prefetch: () => {},
    }),
    [],
  )
}

export function useSearchParams() {
  return new URLSearchParams()
}
