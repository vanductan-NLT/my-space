import { useLayoutEffect, useRef, type ReactNode } from 'react'

// "Cửa sổ" chứa một app con (Sổ tập Tân, TanFlow) ngay trong trang, thay cho iframe trước đây.
// CSS của app con đã được thu hẹp vào lớp .ms-<tên> lúc đóng gói và chỉ được nạp khi mở lần đầu.
// --ms-vh là 1% chiều cao khung: CSS của app con dùng nó thay cho vh (vốn đo cả màn hình).

const injected = new Set<string>()

export function injectCss(name: string, css: string) {
  if (injected.has(name)) return
  injected.add(name)
  const tag = document.createElement('style')
  tag.dataset.app = name
  tag.textContent = css
  document.head.append(tag)
}

export function SubFrame({ name, className = '', children }: { name: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const set = () => el.style.setProperty('--ms-vh', `${el.clientHeight / 100}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className={`ms-sub ms-${name} ${className}`.trim()}>
      {children}
    </div>
  )
}
