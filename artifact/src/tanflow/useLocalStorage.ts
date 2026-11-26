import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { kvGet, kvSet } from './cloud-kv'

// Bản useLocalStorage của TanFlow cho artifact: vẫn đọc/ghi localStorage như cũ, nhưng mỗi lần ghi
// thì báo đẩy khoá đó lên kho của artifact (./cloud-kv). Ngôn ngữ và giao diện lấy theo My Space.

const subscribeHtml = (cb: () => void) => {
  const mo = new MutationObserver(cb)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'data-theme'] })
  return () => mo.disconnect()
}
const readLang = () => (document.documentElement.lang === 'en' ? 'en' : 'vi')
const readTheme = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark')

const FOLLOW: Record<string, () => string> = {
  'focusflow-language': readLang,
  'focusflow-theme': readTheme,
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((prev: T) => T)) => void] {
  const follow = FOLLOW[key]
  const followed = useSyncExternalStore(subscribeHtml, follow ?? (() => ''), () => '')
  const isInitialMount = useRef(true)

  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = kvGet(key)
      if (item !== null) return JSON.parse(item) as T
    } catch (error) {
      console.warn(`Error reading localStorage key "${key}":`, error)
    }
    return initialValue
  })

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      return
    }
    if (follow) return
    try {
      kvSet(key, JSON.stringify(storedValue))
    } catch (error) {
      console.warn(`Error setting localStorage key "${key}":`, error)
    }
  }, [key, storedValue, follow])

  const setValue = useCallback((value: T | ((prev: T) => T)) => {
    setStoredValue(prev => (value instanceof Function ? value(prev) : value))
  }, [])

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === key && event.newValue !== null) {
        try {
          setStoredValue(JSON.parse(event.newValue) as T)
        } catch {
          /* bỏ qua */
        }
      }
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [key])

  if (follow) return [followed as unknown as T, setValue]
  return [storedValue, setValue]
}
