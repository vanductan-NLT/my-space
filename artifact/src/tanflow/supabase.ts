// TanFlow chỉ dùng Supabase để lấy video Pexels; artifact không gọi được máy chủ ngoài nên trả lỗi ngay.
const offline = async () => ({ data: null, error: new Error('offline') })

export const supabase = {
  functions: { invoke: offline },
  from: () => ({ select: offline, insert: offline, update: offline, delete: offline }),
}
