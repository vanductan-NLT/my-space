import { Download, RefreshCw, Upload } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import { useI18n } from 'myspace/lib/i18n'
import { Modal } from 'myspace/components/modal'
import { buildBackupZip, importAll, type ImportReport } from '../backup/backup'
import { saveFile } from '../cloud/downloads'
import { flushAll, onSyncStatus, syncStatus } from '../cloud/mirror'

// Mục "Dữ liệu và sao lưu" trong Cài đặt: trạng thái đồng bộ, tải bản sao lưu, nhập dữ liệu.

const TANFLOW_SNIPPET =
  "copy(JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('focusflow-')))))"

export function DataSection() {
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const s = useSyncExternalStore(onSyncStatus, syncStatus)
  const [busy, setBusy] = useState('')
  const [importOpen, setImportOpen] = useState(false)

  const status =
    s.phase === 'error'
      ? vi
        ? `Chưa lưu được lên cloud: ${s.error}`
        : `Not saved to the cloud: ${s.error}`
      : s.phase === 'offline'
        ? vi
          ? 'Chưa nối được cloud. Dữ liệu đang nằm trên máy này và sẽ tự lưu lên khi nối lại.'
          : 'Cloud not connected. Your data is on this device and will upload when it reconnects.'
        : s.phase === 'saving'
          ? vi
            ? `Đang lưu ${s.pending} mục lên cloud…`
            : `Saving ${s.pending} items to the cloud…`
          : vi
            ? 'Mọi thứ đã lưu trên cloud của tài khoản Claude này.'
            : 'Everything is saved in this Claude account’s cloud.'

  const exportZip = async (withPhotos: boolean) => {
    setBusy(vi ? 'Đang gom dữ liệu…' : 'Collecting your data…')
    try {
      const { blob } = await buildBackupZip(withPhotos, m => setBusy(`${vi ? 'Đang gom' : 'Collecting'}: ${m}`))
      const day = new Date().toISOString().slice(0, 10)
      setBusy(vi ? 'Đang chờ bạn chọn nơi lưu…' : 'Waiting for you to save…')
      await saveFile(`my-space-sao-luu-${day}.zip`, blob)
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="settings-group" aria-labelledby="settings-data">
      <h4 id="settings-data">{vi ? 'Dữ liệu và sao lưu' : 'Data and backup'}</h4>
      <p className="data-status" data-state={s.phase}>
        <span className="dot" aria-hidden="true" />
        <span>{status}</span>
      </p>
      {(s.phase === 'error' || s.phase === 'offline') && (
        <button type="button" className="settings-row" onClick={() => void flushAll()}>
          <span>
            <strong>{vi ? 'Thử lưu lại ngay' : 'Retry saving now'}</strong>
          </span>
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      )}
      <button type="button" className="settings-row" disabled={!!busy} onClick={() => void exportZip(true)}>
        <span>
          <strong>{vi ? 'Tải bản sao lưu (.zip)' : 'Download a backup (.zip)'}</strong>
          <small>{busy || (vi ? 'Cả trang viết, bảng vẽ, TanFlow, số liệu tập và ảnh. Dùng để chuyển sang tài khoản Claude khác.' : 'Pages, boards, TanFlow, workouts and photos. Use it to move to another Claude account.')}</small>
        </span>
        <Download size={18} aria-hidden="true" />
      </button>
      <button type="button" className="settings-row" disabled={!!busy} onClick={() => void exportZip(false)}>
        <span>
          <strong>{vi ? 'Sao lưu nhanh, không kèm ảnh' : 'Quick backup without photos'}</strong>
          <small>{vi ? 'File nhỏ, chỉ có chữ và số liệu.' : 'A small file with text and numbers only.'}</small>
        </span>
        <Download size={18} aria-hidden="true" />
      </button>
      <button type="button" className="settings-row" onClick={() => setImportOpen(true)}>
        <span>
          <strong>{vi ? 'Nhập dữ liệu' : 'Import data'}</strong>
          <small>{vi ? 'Từ bản sao lưu, My Space cũ, TanFlow cũ, Google Sheet (CSV) hoặc ảnh.' : 'From a backup, old My Space, old TanFlow, Google Sheet (CSV) or photos.'}</small>
        </span>
        <Upload size={18} aria-hidden="true" />
      </button>
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    </section>
  )
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { lang } = useI18n()
  const vi = lang === 'vi'
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [pasted, setPasted] = useState('')
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState('')
  const [report, setReport] = useState<ImportReport | null>(null)
  const [copied, setCopied] = useState(false)

  const add = (list: FileList | null) => {
    if (list?.length) setFiles(f => [...f, ...Array.from(list)])
  }

  const run = async () => {
    setBusy(vi ? 'Đang nhập…' : 'Importing…')
    try {
      setReport(await importAll(files, pasted, m => setBusy(m)))
      setFiles([])
      setPasted('')
    } catch (e) {
      setReport({ lines: [e instanceof Error ? e.message : String(e)], reloadMySpace: false, reloadSotap: false })
    } finally {
      setBusy('')
    }
  }

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(TANFLOW_SNIPPET)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Modal title={vi ? 'Nhập dữ liệu' : 'Import data'} onClose={onClose}>
      <div className="data-import">
        <label
          className="data-drop"
          data-over={over || undefined}
          onDragOver={e => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={e => {
            e.preventDefault()
            setOver(false)
            add(e.dataTransfer.files)
          }}
        >
          <strong>{vi ? 'Chọn hoặc kéo thả file vào đây' : 'Choose or drop files here'}</strong>
          <span>{vi ? '.zip sao lưu, .json, .csv (tab Google Sheet), ảnh tên theo ngày (2026-10-20.jpg)' : 'Backup .zip, .json, .csv (Google Sheet tabs), photos named by date (2026-10-20.jpg)'}</span>
          <input id="data-import-files" ref={input} type="file" multiple hidden accept=".zip,.json,.csv,image/*" onChange={e => add(e.target.files)} />
        </label>
        {files.length > 0 && (
          <p className="data-help">
            {vi ? 'Sẽ nhập' : 'Will import'}: {files.map(f => f.name).join(', ')}
          </p>
        )}
        <details>
          <summary className="data-help">{vi ? 'Số liệu Sổ tập từ web cũ (so-tap-tan.vercel.app)' : 'Workout data from the old site (so-tap-tan.vercel.app)'}</summary>
          <p className="data-help">
            {vi
              ? 'Đăng nhập web cũ trong Chrome, mở thêm một tab với địa chỉ so-tap-tan.vercel.app/api/data, bấm Ctrl+S để lưu thành file, rồi kéo file đó vào ô trên. Cân nặng, buổi tập và các hiệp sẽ được nhập; ảnh thì tải riêng.'
              : 'Log in to the old site in Chrome, open so-tap-tan.vercel.app/api/data in a new tab, press Ctrl+S to save it, then drop that file above. Weights, sessions and sets are imported; photos are separate.'}
          </p>
        </details>
        <details>
          <summary className="data-help">{vi ? 'Dữ liệu TanFlow ở trang cũ (tanflow.vercel.app)' : 'TanFlow data from the old site (tanflow.vercel.app)'}</summary>
          <p className="data-help">
            {vi
              ? 'Mở trang TanFlow cũ trên máy tính, bấm F12, vào tab Console, dán lệnh dưới đây rồi Enter. Dữ liệu được chép vào bộ nhớ tạm; dán vào ô bên dưới.'
              : 'Open the old TanFlow site on a computer, press F12, open the Console tab, paste the line below and press Enter. Your data is copied; paste it in the box below.'}
          </p>
          <p className="data-help">
            <code>{TANFLOW_SNIPPET}</code>
          </p>
          <div className="data-actions">
            <button type="button" className="button" onClick={() => void copySnippet()}>
              {copied ? (vi ? 'Đã chép lệnh' : 'Copied') : vi ? 'Chép lệnh' : 'Copy the line'}
            </button>
          </div>
          <textarea
            id="data-import-paste"
            className="data-paste"
            placeholder={vi ? 'Dán dữ liệu TanFlow (JSON) vào đây' : 'Paste TanFlow data (JSON) here'}
            value={pasted}
            onChange={e => setPasted(e.target.value)}
          />
        </details>
        <div className="data-actions">
          <button type="button" className="button primary" disabled={!!busy || (!files.length && !pasted.trim())} onClick={() => void run()}>
            {busy || (vi ? 'Nhập' : 'Import')}
          </button>
          {files.length > 0 && !busy && (
            <button type="button" className="button" onClick={() => setFiles([])}>
              {vi ? 'Bỏ chọn file' : 'Clear files'}
            </button>
          )}
        </div>
        {report && (
          <>
            <pre className="data-log">{report.lines.join('\n')}</pre>
            {report.reloadMySpace && (
              <div className="data-actions">
                <button type="button" className="button primary" onClick={() => location.reload()}>
                  {vi ? 'Tải lại để thấy dữ liệu mới' : 'Reload to see the new data'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
