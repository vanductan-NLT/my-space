'use client'

import { TimerReset } from 'lucide-react'
import { useI18n } from 'myspace/lib/i18n'
import 'myspace/components/work/work.css'
import { FullModeButton } from 'myspace/components/full-mode'
import dynamic from '../shims/next-dynamic'

// Bản artifact của chế độ Work: TanFlow chạy ngay trong trang, dữ liệu lưu trên cloud.

const TanflowRoot = dynamic(() => import('../tanflow/root'), {
  loading: () => (
    <div className="frame-status">
      <div className="spinner" />
    </div>
  ),
})

export default function WorkWorkspace() {
  useI18n()
  return (
    <div className="work-mode">
      <header className="work-header">
        <div className="work-title">
          <span className="work-mark">
            <TimerReset size={19} />
          </span>
          <strong>TanFlow</strong>
        </div>
        <div className="work-header-actions">
          <FullModeButton />
        </div>
      </header>
      <div className="frame-stage">
        <TanflowRoot />
      </div>
    </div>
  )
}
