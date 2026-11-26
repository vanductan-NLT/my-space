// Video nền Pexels cần gọi máy chủ ngoài (artifact chặn). Bản này luôn tắt video nền, nên TanFlow
// dùng nền gradient động (BackgroundScene) và hiện bảng chọn màu nền trong Cài đặt.

export type VideoRefreshMode = 'off' | 'on-pomodoro' | 'on-video-end' | '10' | '15' | '30' | '60'

export interface PexelsSettings {
  enabled: boolean
  category: string
  refreshMode: VideoRefreshMode
}

const CATEGORIES = ['random', 'nature', 'forest', 'ocean', 'mountains', 'sky', 'rain', 'sunset', 'clouds'] as const
export type VideoCategory = (typeof CATEGORIES)[number]

const SETTINGS: PexelsSettings = { enabled: false, category: 'nature', refreshMode: 'off' }

export function usePexelsVideo() {
  return {
    settings: SETTINGS,
    updateSettings: (_s: Partial<PexelsSettings>) => {},
    videoUrl: null as string | null,
    videoKey: 0,
    isLoading: false,
    error: null as string | null,
    refreshVideo: () => {},
    categories: CATEGORIES,
    shouldRefreshOnPomodoro: false,
    shouldRefreshOnVideoEnd: false,
    hasApiKey: false,
  }
}
