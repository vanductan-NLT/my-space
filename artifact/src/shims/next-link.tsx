import { forwardRef, type AnchorHTMLAttributes, type MouseEvent } from 'react'
import { navigate } from './next-navigation'

// Thay cho next/link: liên kết nội bộ "/work" thành "#work".
type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string; prefetch?: boolean; replace?: boolean; scroll?: boolean }

const Link = forwardRef<HTMLAnchorElement, Props>(function Link({ href, prefetch: _p, replace, scroll: _s, onClick, ...rest }, ref) {
  const internal = href.startsWith('/')
  return (
    <a
      ref={ref}
      href={internal ? `#${href.replace(/^\/+/, '')}` : href}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e)
        if (!internal || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        navigate(href, replace)
      }}
      {...rest}
    />
  )
})

export default Link
