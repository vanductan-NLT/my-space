import { useSyncExternalStore } from 'react'

// Giao diện của TanFlow theo My Space (data-theme trên <html>); khung TanFlow tự gắn lớp "dark".
type Theme = 'light' | 'dark'

const subscribe = (cb: () => void) => {
  const mo = new MutationObserver(cb)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => mo.disconnect()
}
const read = (): Theme => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark')

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark' as Theme)
  return { theme, setTheme: (_t: Theme) => {}, toggleTheme: () => {} }
}
