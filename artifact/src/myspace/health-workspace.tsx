'use client'

import { Dumbbell } from 'lucide-react'
import { useI18n } from 'myspace/lib/i18n'
import 'myspace/components/work/work.css'
import 'myspace/components/health/health.css'
import { FullModeButton } from 'myspace/components/full-mode'
import dynamic from '../shims/next-dynamic'

// Bản artifact của chế độ Health: Sổ tập Tân chạy ngay trong trang (không còn iframe, không còn
// mật khẩu riêng), dữ liệu nằm trong kho của artifact cùng với My Space.

const SotapRoot = dynamic(() => import('../sotap/root'), {
  loading: () => (
    <div className="frame-status">
      <div className="spinner" />
    </div>
  ),
})

export default function HealthWorkspace() {
  const { t } = useI18n()
  return (
    <div className="work-mode health-mode">
      <header className="work-header">
        <div className="work-title">
          <span className="work-mark">
            <Dumbbell size={19} />
          </span>
          <strong>{t('Health')}</strong>
        </div>
        <div className="work-header-actions">
          <FullModeButton />
        </div>
      </header>
      <div className="frame-stage">
        <SotapRoot />
      </div>
    </div>
  )
}
