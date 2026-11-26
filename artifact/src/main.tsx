import { installDownloadShim } from './cloud/downloads'
import { flushAll } from './cloud/mirror'

// Điểm vào của artifact. Thứ tự: chặn tải file kiểu cũ -> kiểm tra IndexedDB (nếu bị chặn thì dùng
// bộ nhớ tạm) -> nạp My Space (lớp Dexie chỉ được tạo sau bước kiểm tra).

installDownloadShim()

async function idbWorks(): Promise<boolean> {
  try {
    if (typeof indexedDB === 'undefined') return false
    return await new Promise<boolean>(resolve => {
      const timer = setTimeout(() => resolve(false), 3000)
      const req = indexedDB.open('my-space-probe')
      req.onsuccess = () => {
        clearTimeout(timer)
        req.result.close()
        resolve(true)
      }
      req.onerror = () => {
        clearTimeout(timer)
        resolve(false)
      }
    })
  } catch {
    return false
  }
}

async function start() {
  // Chưa chọn ngôn ngữ thì mặc định tiếng Việt (bản web cũ đoán theo trình duyệt).
  try {
    if (!localStorage.getItem('my-space:lang')) {
      localStorage.setItem('my-space:lang', 'vi')
      document.documentElement.lang = 'vi'
    }
  } catch {
    /* localStorage bị chặn */
  }
  if (!(await idbWorks())) {
    const [{ default: Dexie }, fake] = await Promise.all([import('dexie'), import('fake-indexeddb')])
    Dexie.dependencies.indexedDB = fake.indexedDB
    Dexie.dependencies.IDBKeyRange = fake.IDBKeyRange
  }
  const { mount } = await import('./myspace/app')
  await mount(document.getElementById('root')!)
}

// Rời trang hoặc ẩn tab: gửi ngay thay đổi còn chờ.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void flushAll()
})
window.addEventListener('pagehide', () => void flushAll())

start().catch(e => {
  console.error(e)
  const root = document.getElementById('root')
  if (root) root.innerHTML = `<main class="center-state ms-boot"><p class="ms-boot-text">Không mở được My Space. Tải lại trang để thử lại.</p></main>`
})
