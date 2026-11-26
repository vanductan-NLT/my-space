import { useEffect } from 'react'
import css from 'virtual:sotap-css'
import { injectCss, SubFrame } from '../myspace/sub-frame'
import { AppShell } from './AppShell'

// Sổ tập Tân bên trong chế độ Health của My Space.
injectCss('sotap', css)

export default function SotapRoot() {
  useEffect(() => {
    // Chế độ nhúng: ẩn tiêu đề và nút giao diện/ngôn ngữ của Sổ tập (My Space đã có).
    document.documentElement.setAttribute('data-embed', '')
  }, [])
  return (
    <SubFrame name="sotap">
      <AppShell />
    </SubFrame>
  )
}
