// Truy cập các khả năng của Claude artifact (db, assets, downloads).
// Mỗi khả năng có thể vắng mặt (mở ngoài claude.ai, chưa đăng nhập, bị chặn): luôn trả null thay vì lỗi.

export type DbSnap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
export type DbQuerySnap = { docs: DbSnap[]; size: number; metadata?: { fromCache: boolean } }
export type DbQuery = {
  where(field: string, op: string, value: unknown): DbQuery
  orderBy(field: string, dir?: 'asc' | 'desc'): DbQuery
  limit(n: number): DbQuery
  get(): Promise<DbQuerySnap>
}
export type DbDocRef = {
  get(): Promise<DbSnap>
  set(data: Record<string, unknown>): Promise<void>
  delete(): Promise<void>
}
export type DbCollection = DbQuery & { doc(id?: string): DbDocRef }
export type CloudDb = { doc(path: string): DbDocRef; collection(path: string): DbCollection }

export type AssetsApi = {
  upload(blob: Blob, opts?: { type?: string }): Promise<{ id: string; url: string; sizeBytes: number; contentType: string }>
  delete(ref: string): Promise<{ deleted: boolean }>
  list(): Promise<{ assets: { id: string; url: string; sizeBytes: number; contentType: string; createdAt: string }[]; usage: { files: number; bytes: number; maxFiles: number; maxBytes: number } }>
}
export type DownloadsApi = { save(req: { filename: string; data: string | Blob | ArrayBuffer | ArrayBufferView }): Promise<{ status: string }> }

type ClaudeRuntime = { use(name: string): Promise<unknown> }
declare global {
  interface Window {
    claude?: ClaudeRuntime
  }
}

const cache = new Map<string, Promise<unknown>>()

function use<T>(name: string): Promise<T | null> {
  let p = cache.get(name)
  if (!p) {
    p = (async () => {
      try {
        const rt = window.claude
        if (!rt || typeof rt.use !== 'function') return null
        return (await rt.use(name)) ?? null
      } catch {
        return null
      }
    })()
    cache.set(name, p)
  }
  return p as Promise<T | null>
}

export const getDb = () => use<CloudDb>('db')
export const getAssets = () => use<AssetsApi>('assets')
export const getDownloads = () => use<DownloadsApi>('downloads')

/** Mã lỗi của db/assets (code), hoặc chuỗi rỗng. */
export const errCode = (e: unknown): string =>
  e && typeof e === 'object' && 'code' in e && typeof (e as { code: unknown }).code === 'string' ? (e as { code: string }).code : ''

export function errText(e: unknown): string {
  const code = errCode(e)
  if (code === 'quota_exceeded') return 'Kho dữ liệu đã đầy. Hãy xoá bớt ảnh hoặc trang không dùng.'
  if (code === 'resource_exhausted' || code === 'rate_limited') return 'Đang ghi quá nhanh, sẽ tự thử lại.'
  if (code === 'revoked' || code === 'not_granted') return 'Không có quyền lưu dữ liệu ở trang này.'
  if (e instanceof Error && e.message) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return 'Không kết nối được kho dữ liệu.'
}

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** Thử lại vài lần với lỗi tạm thời (unavailable, resource_exhausted). */
export async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      const code = errCode(e)
      if (code !== 'unavailable' && code !== 'resource_exhausted' && code !== 'store_unavailable' && code !== 'rate_limited') throw e
      await sleep(600 * 2 ** i + Math.random() * 400)
    }
  }
  throw last
}
