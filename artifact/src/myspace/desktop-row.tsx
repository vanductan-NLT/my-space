import { MonitorDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from 'myspace/lib/i18n'
import { installState, requestInstall, type InstallState } from '../cloud/desktop'

/** Dòng "Cài thành ứng dụng máy tính" trong Cài đặt. */
export function DesktopInstallRow() {
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const [state, setState] = useState<InstallState | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    void installState().then(setState)
  }, [])

  if (state === null) return null

  if (state === 'installed')
    return (
      <div className="settings-row" aria-live="polite">
        <span>
          <strong>{vi ? 'Đã cài thành ứng dụng trên máy này' : 'Installed as an app on this computer'}</strong>
          <small>{vi ? 'Mở My Space từ Start menu, Dock hoặc thanh tác vụ.' : 'Open My Space from the Start menu, Dock or taskbar.'}</small>
        </span>
        <MonitorDown size={18} aria-hidden="true" />
      </div>
    )

  if (state === 'unavailable')
    return (
      <div className="settings-row">
        <span>
          <strong>{vi ? 'Cài thành ứng dụng máy tính' : 'Install as a desktop app'}</strong>
          <small>
            {vi
              ? 'Mở artifact này trong ứng dụng Claude trên máy tính (Windows hoặc Mac), rồi bấm lại vào đây.'
              : 'Open this artifact in the Claude desktop app (Windows or Mac), then come back here.'}
          </small>
        </span>
        <MonitorDown size={18} aria-hidden="true" />
      </div>
    )

  return (
    <button
      type="button"
      className="settings-row"
      onClick={async () => {
        const r = await requestInstall()
        if (r === 'installed') {
          setState('installed')
          setNote('')
        } else if (r === 'failed') setNote(vi ? 'Chưa cài được, thử lại sau.' : "Couldn't install, try again later.")
        else if (r === 'unavailable') setState('unavailable')
      }}
    >
      <span>
        <strong>{vi ? 'Cài thành ứng dụng máy tính' : 'Install as a desktop app'}</strong>
        <small>{note || (vi ? 'Cửa sổ riêng, biểu tượng riêng, dữ liệu vẫn là dữ liệu trên cloud này.' : 'Its own window and icon, same cloud data.')}</small>
      </span>
      <MonitorDown size={18} aria-hidden="true" />
    </button>
  )
}
