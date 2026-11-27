// Hỏi Claude ngay trong trang (khả năng "sample" của artifact). Mỗi lần hỏi dùng lượt Claude của chính
// người xem; lần đầu Claude hỏi họ có cho phép không. Claude chỉ thấy đúng phần chữ trang gửi kèm.

export type AiMessage = { role: 'user' | 'assistant'; content: string }
type SampleOptions = {
  onText?: (u: { text: string; delta: string }) => void
  signal?: AbortSignal
  modelTier?: 'default' | 'complex' | 'quick'
  cache?: boolean | { gcTime?: number; refresh?: boolean }
}
type SampleFn = ((input: string | AiMessage[], opts?: SampleOptions) => Promise<{ text: string; truncated: boolean }>) & {
  json: <T = unknown>(input: string | AiMessage[], opts?: SampleOptions) => Promise<T>
}

let cached: Promise<SampleFn | null> | null = null
/** Hàm hỏi Claude, hoặc null nếu trang này không hỏi được (ngoài claude.ai, bị tắt). */
export function getAi(): Promise<SampleFn | null> {
  cached ??= (async () => {
    try {
      return ((await window.claude?.use('sample')) as SampleFn | null) ?? null
    } catch {
      return null
    }
  })()
  return cached
}

const code = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '')

/** Lỗi thì ẩn hẳn tính năng (không hỏi lại) hay để người dùng thử lại. */
export const aiGone = (e: unknown) => ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code(e))

export function aiErrorText(e: unknown, vi = true): string {
  switch (code(e)) {
    case 'cancelled':
      return ''
    case 'not_granted':
      return vi ? 'Bạn chưa cho phép trang này dùng Claude. Tải lại trang để được hỏi lại.' : "You haven't allowed this page to use Claude. Reload to be asked again."
    case 'sampling_disabled':
    case 'not_declared':
    case 'capability_disabled':
    case 'capability_removed':
      return vi ? 'Tài khoản hoặc khung xem này không dùng được Claude.' : "Claude isn't available for this account or view."
    case 'rate_limited':
      return vi ? 'Đã chạm giới hạn lượt dùng Claude. Thử lại sau ít phút.' : 'Claude usage limit reached. Try again in a few minutes.'
    case 'session_expired':
      return vi ? 'Phiên đăng nhập Claude đã hết. Đăng nhập lại rồi thử.' : 'Your Claude session expired. Sign in again.'
    case 'prompt_too_large':
      return vi ? 'Nội dung quá dài. Chọn một đoạn ngắn hơn rồi hỏi lại.' : 'Too much text. Select a shorter part and ask again.'
    case 'refused':
      return vi ? 'Claude không trả lời yêu cầu này. Thử hỏi cách khác.' : "Claude declined this request. Try asking differently."
    case 'no_weight':
      return vi ? 'Claude chưa đưa được mức tạ cho bài này. Bấm thử lại, hoặc nhập tạ theo mục tiêu công thức.' : "Claude couldn't give a weight for this lift. Try again, or enter the formula target."
    case 'invalid_json':
      return vi ? 'Claude trả lời sai định dạng. Bấm thử lại.' : 'Claude replied in the wrong format. Try again.'
    default:
      return vi ? 'Chưa hỏi được Claude (mất kết nối hoặc lỗi tạm thời). Bấm thử lại.' : "Couldn't reach Claude (connection or temporary error). Try again."
  }
}
