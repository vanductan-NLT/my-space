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

// window.scrollTo (Sổ tập Tân gọi khi đổi tab) cuộn trang chính, không cuộn khung con:
// chuyển thêm sang lớp cuộn của khung con đang hiện trên màn hình.
let scrollPatched = false
function patchWindowScroll() {
  if (scrollPatched) return
  scrollPatched = true
  const original = window.scrollTo.bind(window)
  window.scrollTo = ((...args: unknown[]) => {
    ;(original as (...a: unknown[]) => void)(...args)
    document.querySelectorAll<HTMLElement>('.ms-scroll').forEach(el => {
      if (el.offsetParent !== null) (el.scrollTo as (...a: unknown[]) => void)(...args)
    })
  }) as typeof window.scrollTo
}

/**
 * Hai lớp: lớp ngoài (.ms-sub) đứng yên và là khối chứa của mọi phần tử position: fixed trong app
 * con (nền, thanh đầu, thanh tab dưới, hộp thoại), như cửa sổ của iframe trước đây; lớp trong
 * (.ms-scroll) mới là chỗ cuộn nội dung. Nếu gộp làm một, phần "fixed" bị cuộn trôi theo nội dung.
 */
export function SubFrame({ name, className = '', children }: { name: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    patchWindowScroll()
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
      <div className="ms-scroll">{children}</div>
    </div>
  )
}
