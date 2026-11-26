// Bản AppShell của My Space cho artifact (xem artifact/build.mjs, bảng OVERRIDES).
'use client'

import { Aperture, Brush, ChevronLeft, ChevronRight, Dumbbell, FileText, LayoutGrid, ListTodo, PanelsTopLeft, Settings } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { FloatingMascot, MascotLogo } from 'myspace/components/mascot'
import { SettingsSheet } from 'myspace/components/settings-sheet'
import { useI18n } from '@/lib/i18n'
import { ExitFullModeButton, FullModeContext, type FullModeKind } from 'myspace/components/full-mode'
import { useScreenWakeLock } from '@/lib/use-screen-wake-lock'
import { isTypingTarget } from '@/lib/keyboard-shortcuts'
import { Modal } from 'myspace/components/modal'

const WorkWorkspace = dynamic(() => import('myspace/components/work/work-workspace'))
const HealthWorkspace = dynamic(() => import('myspace/components/health/health-workspace'))

// Bản artifact: thêm Không gian (màn hình chính) và Việc. Trên điện thoại thanh dưới chỉ hiện các chế độ
// có mobile: true; Vẽ và Khung ảnh mở từ Không gian.
const modes = [
  { href: '/space', label: 'Space', vi: 'Không gian', icon: LayoutGrid, shortcut: '0', mobile: true },
  { href: '/tasks', label: 'Tasks', vi: 'Việc', icon: ListTodo, shortcut: '6', mobile: true },
  { href: '/write', label: 'Write', vi: 'Viết', icon: FileText, shortcut: '1', mobile: true },
  { href: '/create', label: 'Create', vi: 'Vẽ', icon: Brush, shortcut: '2', mobile: false },
  { href: '/work', label: 'Work', vi: 'Làm việc', icon: PanelsTopLeft, shortcut: '3', mobile: true },
  { href: '/frame', label: 'Frame', vi: 'Khung ảnh', icon: Aperture, shortcut: '4', mobile: false },
  { href: '/health', label: 'Health', vi: 'Sức khỏe', icon: Dumbbell, shortcut: '5', mobile: true },
] as const

export function AppShell({ children }: { children: React.ReactNode }) {
  useScreenWakeLock()
  const pathname = usePathname()
  const { t, lang } = useI18n()
  const name = (m: (typeof modes)[number]) => (lang === 'vi' ? m.vi : m.label)
  const router = useRouter()
  const [expanded, setExpanded] = useState(false)
  const [modKey, setModKey] = useState('Ctrl+')
  const onWork = pathname === '/work'
  const onHealth = pathname === '/health'
  // TanFlow is loaded the first time Work is opened, then kept alive while
  // other modes are shown so a running timer is not reset. Health works the
  // same way, so a workout in progress (inputs, rest timer) survives a switch.
  const [workOpened, setWorkOpened] = useState(onWork)
  const [healthOpened, setHealthOpened] = useState(onHealth)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  // Shown unless turned off in Settings (read after mount: localStorage is client-only).
  const [mascotOn, setMascotOn] = useState(false)
  const [fullMode, setFullMode] = useState<{ active: boolean; kind: FullModeKind }>({ active: false, kind: 'full' })

  useEffect(() => {
    try {
      setMascotOn(localStorage.getItem('my-space:mascot-hidden') !== '1')
    } catch {
      setMascotOn(true)
    }
  }, [])

  const changeMascot = (on: boolean) => {
    setMascotOn(on)
    try {
      localStorage.setItem('my-space:mascot-hidden', on ? '0' : '1')
    } catch {}
  }

  // Tab title in the interface language (the server renders it in English).
  useEffect(() => {
    const mode = modes.find(m => m.href === pathname)
    if (mode) document.title = `${name(mode)} · My Space`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, lang])

  useEffect(() => {
    localStorage.setItem('my-space:last-mode', pathname)
    if (pathname === '/work') setWorkOpened(true)
    if (pathname === '/health') setHealthOpened(true)
    setFullMode(value => (value.active ? { ...value, active: false } : value))
  }, [pathname])

  useEffect(() => {
    setExpanded(localStorage.getItem('my-space:rail') === 'expanded')
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setModKey('⌘')
  }, [])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const command = e.metaKey || e.ctrlKey
      if (command && !e.altKey && !e.shiftKey && modes.some(m => m.shortcut === e.key)) {
        e.preventDefault()
        const target = modes.find(m => m.shortcut === e.key)
        if (target) router.push(target.href)
      } else if (command && !e.altKey && !e.shiftKey && e.key === ',') {
        e.preventDefault()
        setShortcutsOpen(false)
        setSettingsOpen(true)
      } else if (command && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setFullMode(value => ({ active: !value.active, kind: pathname === '/write' ? 'focus' : 'full' }))
      } else if (!command && !e.altKey && !e.shiftKey && e.key === '?' && !isTypingTarget(e.target)) {
        e.preventDefault()
        setSettingsOpen(false)
        setShortcutsOpen(true)
      } else if (e.key === 'Escape') {
        setFullMode(value => (value.active ? { ...value, active: false } : value))
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [pathname, router])

  const toggleRail = () => {
    setExpanded(v => {
      const next = !v
      localStorage.setItem('my-space:rail', next ? 'expanded' : 'collapsed')
      return next
    })
  }

  const navLinks = modes.map(m => {
    const { href, icon: Icon, shortcut } = m
    const label = name(m)
    const isActive = pathname === href
    return (
      <Link
        key={href}
        className={`nav-link ${isActive ? 'active' : ''}`}
        href={href}
        aria-current={isActive ? 'page' : undefined}
        data-mobile={m.mobile ? 'true' : 'false'}
        title={`${label} (${modKey}${shortcut})`}
      >
        <Icon size={20} />
        <span className="nav-label">{label}</span>
      </Link>
    )
  })

  const fullModeValue = {
    active: fullMode.active,
    kind: fullMode.kind,
    enter: (kind: FullModeKind = 'full') => setFullMode({ active: true, kind }),
    exit: () => setFullMode(value => ({ ...value, active: false })),
  }

  return (
    <FullModeContext.Provider value={fullModeValue}>
    <div className={`app-shell ${expanded ? 'rail-expanded' : ''} ${fullMode.active ? 'full-mode' : ''}`}>
      <ExitFullModeButton />
      <aside className={`rail ${expanded ? 'expanded' : ''}`} aria-label={t('Workspace navigation')}>
        {/* Not a link: "/" is outside this layout, so it reloaded the shell (and TanFlow). */}
        <Link className="brand" href="/space" title={name(modes[0])} aria-label={name(modes[0])}>
          <span className="brand-mark">
            <MascotLogo />
          </span>
          <span className="brand-name">My Space</span>
        </Link>

        <nav className="rail-nav">{navLinks}</nav>

        <div className="rail-footer">
          <button className="icon-button" onClick={() => setSettingsOpen(true)} title={`${t('Settings')} (${modKey},)`} aria-label={t('Settings')} aria-haspopup="dialog">
            <Settings size={19} />
            <span className="footer-label">{t('Settings')}</span>
          </button>

          <button
            className="icon-button"
            onClick={toggleRail}
            title={t(expanded ? 'Collapse navigation' : 'Expand navigation')}
            aria-label={t(expanded ? 'Collapse navigation' : 'Expand navigation')}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronLeft size={19} /> : <ChevronRight size={19} />}
            <span className="footer-label">{t('Collapse')}</span>
          </button>
        </div>
      </aside>

      {/* Phones: workspace modes, then Settings (theme, install, mascot). */}
      <nav className="mobile-nav" aria-label={t('Workspace navigation')}>
        {navLinks}
        <button type="button" className="nav-link settings-tab" onClick={() => setSettingsOpen(true)} aria-haspopup="dialog">
          <Settings size={20} />
          <span className="nav-label">{t('Settings')}</span>
        </button>
      </nav>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} mascotOn={mascotOn} onMascotChange={changeMascot} onOpenShortcuts={() => setShortcutsOpen(true)} />
      {shortcutsOpen && (
        <Modal title={t('Keyboard shortcuts')} onClose={() => setShortcutsOpen(false)}>
          <div className="shortcut-list">
            {modes.map(m => (
              <div className="shortcut-row" key={m.href}><span>{name(m)}</span><kbd>{modKey}{m.shortcut}</kbd></div>
            ))}
            <div className="shortcut-row"><span>{t('Settings')}</span><kbd>{modKey},</kbd></div>
            <div className="shortcut-row"><span>{t('Toggle full mode')}</span><kbd>{modKey}⇧F</kbd></div>
            <div className="shortcut-row"><span>{t('Quick find a page')}</span><kbd>{modKey}P</kbd></div>
            <div className="shortcut-row"><span>{t('Move block up / down')}</span><kbd>Alt⇧↑↓</kbd></div>
            <div className="shortcut-row"><span>{t('Show keyboard shortcuts')}</span><kbd>?</kbd></div>
            <div className="shortcut-row"><span>{t('Exit full mode or close dialog')}</span><kbd>Esc</kbd></div>
          </div>
        </Modal>
      )}
      {mascotOn && <FloatingMascot />}


      <main className="workspace">
        {children}
        {workOpened && (
          <div className="work-host" hidden={!onWork}>
            <WorkWorkspace />
          </div>
        )}
        {healthOpened && (
          <div className="work-host" hidden={!onHealth}>
            <HealthWorkspace />
          </div>
        )}
      </main>
    </div>
    </FullModeContext.Provider>
  )
}
