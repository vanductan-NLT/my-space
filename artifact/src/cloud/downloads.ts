import { errCode, getDownloads } from './runtime'

// Trong artifact, trình duyệt chặn mọi lượt tải file do trang tự bắt đầu (<a download>, blob:).
// Mọi nút Tải/Xuất của ba app đều đi đường <a download href="blob:..."> rồi click(), nên ở đây
// chặn đúng chỗ đó và chuyển sang hộp thoại lưu file của Claude (khả năng "downloads").

const ALLOWED = new Set('gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig'.split(' '))

/** Đuôi file không được phép (ví dụ .tldr) thì thêm .json để vẫn lưu được. */
export function safeFilename(name: string): string {
  const clean = name.trim() || 'download'
  const ext = clean.includes('.') ? clean.split('.').pop()!.toLowerCase() : ''
  if (ALLOWED.has(ext)) return clean
  return `${clean}${ext === 'tldr' ? '.json' : '.txt'}`
}

let toastHost: HTMLDivElement | null = null
/** Thông báo nhỏ ở đáy màn hình, dùng chung cho phần lưu file và đồng bộ. */
export function notify(message: string, ms = 4000) {
  if (!toastHost) {
    toastHost = document.createElement('div')
    toastHost.className = 'cloud-toast-host'
    toastHost.setAttribute('role', 'status')
    toastHost.setAttribute('aria-live', 'polite')
    document.body.append(toastHost)
  }
  const el = document.createElement('div')
  el.className = 'cloud-toast'
  el.textContent = message
  toastHost.append(el)
  setTimeout(() => el.remove(), ms)
}

const isVi = () => (document.documentElement.lang || 'vi').startsWith('vi')

/** Lưu một file về máy người xem. Trả false nếu họ huỷ hoặc không lưu được. */
export async function saveFile(filename: string, data: Blob | string): Promise<boolean> {
  const downloads = await getDownloads()
  if (!downloads) {
    notify(isVi() ? 'Trang này không lưu file về máy được. Hãy mở artifact trên claude.ai.' : "This page can't save files here. Open the artifact on claude.ai.")
    return false
  }
  try {
    await downloads.save({ filename: safeFilename(filename), data })
    return true
  } catch (e) {
    const code = errCode(e)
    if (code === 'declined') return false
    if (code === 'host_unavailable')
      notify(isVi() ? 'Ứng dụng này không lưu file được. Mở artifact trên trình duyệt hoặc máy tính.' : "This app can't save files. Open the artifact in a browser or on a computer.")
    else if (code === 'rate_limited') notify(isVi() ? 'Đang có một hộp thoại lưu file, thử lại sau.' : 'A save dialog is already open, try again in a moment.')
    else notify(isVi() ? 'Không lưu được file.' : "Couldn't save the file.")
    return false
  }
}

async function saveFromAnchor(a: HTMLAnchorElement) {
  const name = a.getAttribute('download') || a.href.split('/').pop() || 'download'
  try {
    const blob = await (await fetch(a.href)).blob()
    await saveFile(name, blob)
  } catch {
    notify(isVi() ? 'Không đọc được file để lưu.' : "Couldn't read the file to save.")
  }
}

const isSavable = (a: HTMLAnchorElement) =>
  a.hasAttribute('download') && (/^(blob:|data:)/.test(a.href) || new URL(a.href, location.href).origin === location.origin)

export function installDownloadShim() {
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (isSavable(this)) {
      void saveFromAnchor(this)
      return
    }
    return click.call(this)
  }
  // Người dùng bấm thẳng vào một liên kết tải file.
  document.addEventListener(
    'click',
    e => {
      const a = (e.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null
      if (a && isSavable(a)) {
        e.preventDefault()
        void saveFromAnchor(a)
      }
    },
    true,
  )
}
