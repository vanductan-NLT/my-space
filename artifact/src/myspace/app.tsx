import { useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell } from 'myspace/components/app-shell'
import { ThemeProvider } from 'myspace/components/theme-context'
import { I18nProvider, useI18n } from 'myspace/lib/i18n'
import { flushAll, onSyncStatus, syncStatus } from '../cloud/mirror'
import { getDb } from '../cloud/runtime'
import dynamic from '../shims/next-dynamic'
import { currentPath, usePathname } from '../shims/next-navigation'
import { bootTanflowCloud } from '../tanflow/cloud-kv'
import { bootMySpaceCloud, type BootResult } from './cloud-dexie'
import { applyAppIcon } from '../cloud/desktop'
import { bootSpaceCloud } from './space-store'
import { bootKv } from '../cloud/kv'

// Gốc của My Space trong artifact: thay cho app router của Next. Ba chế độ Write, Create, Frame là
// "trang"; Work (TanFlow) và Health (Sổ tập Tân) nằm sẵn trong AppShell như bản gốc.

const spinner = () => (
  <div className="center-state">
    <div className="spinner" />
  </div>
)
const Write = dynamic(() => import('myspace/components/write/writing-workspace'), { loading: spinner })
const Create = dynamic(() => import('myspace/components/create/creative-workspace'), { loading: spinner })
const Frame = dynamic(() => import('myspace/components/frame/frame-studio'), { loading: spinner })
const Space = dynamic(() => import('./space-workspace'), { loading: spinner })
const Tasks = dynamic(() => import('./tasks-workspace'), { loading: spinner })
const WriteAi = dynamic(() => import('./write-ai').then(m => ({ default: m.WriteAi })))

function Page() {
  const path = usePathname()
  if (path === '/write')
    return (
      <>
        <Write />
        <WriteAi />
      </>
    )
  if (path === '/create') return <Create />
  if (path === '/frame') return <Frame />
  if (path === '/space') return <Space />
  if (path === '/tasks') return <Tasks />
  return null
}

const VI_STATUS = {
  saving: 'Đang lưu lên cloud…',
  error: 'Chưa lưu được lên cloud. Bấm để thử lại.',
  offline: 'Chưa nối được cloud: dữ liệu đang nằm trên máy này.',
}
const EN_STATUS = {
  saving: 'Saving to the cloud…',
  error: "Couldn't save to the cloud. Tap to retry.",
  offline: 'Cloud not connected: your data is only on this device.',
}

/** Biểu tượng đồng bộ góc dưới: chỉ hiện khi đang lưu quá 2 giây, khi lỗi hoặc khi không có kho. */
function CloudBadge({ boot }: { boot: BootResult }) {
  const { lang } = useI18n()
  const s = useSyncExternalStore(onSyncStatus, syncStatus)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (s.phase !== 'saving') {
      setSlow(false)
      return
    }
    const timer = setTimeout(() => setSlow(true), 2000)
    return () => clearTimeout(timer)
  }, [s.phase])
  const text = lang === 'vi' ? VI_STATUS : EN_STATUS
  const state = !boot.ok && boot.error === 'offline' ? 'offline' : s.phase
  if (state !== 'error' && state !== 'offline' && !(state === 'saving' && slow)) return null
  const label = state === 'error' ? text.error : state === 'offline' ? text.offline : text.saving
  return (
    <button type="button" className="cloud-badge" data-state={state} title={s.error || label} onClick={() => void flushAll()} aria-live="polite">
      <span className="dot" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}

export async function mount(el: HTMLElement) {
  // Có kho của Claude thì tải dữ liệu trước khi vẽ; không có (mở ngoài claude.ai) thì chạy trên máy.
  void applyAppIcon()
  await getDb()
  const boot: BootResult = await bootMySpaceCloud()
  await Promise.all([bootTanflowCloud(), bootSpaceCloud(), bootKv()])
  if (!location.hash) history.replaceState(null, '', `#${currentPath().slice(1)}`)
  el.textContent = ''
  createRoot(el).render(
    <ThemeProvider>
      <I18nProvider>
        <AppShell>
          <Page />
        </AppShell>
        <CloudBadge boot={boot} />
      </I18nProvider>
    </ThemeProvider>,
  )
}
