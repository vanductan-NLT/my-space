// Thay cho các phần không dùng trong artifact (nút giao diện/ngôn ngữ trùng với My Space,
// nền video YouTube, trình phát YouTube nhỏ, cài đặt Pexels).
function Nothing(_props: Record<string, unknown>) {
  return null
}

export default Nothing
export {
  Nothing as ThemeToggle,
  Nothing as LanguageToggle,
  Nothing as YouTubeVideoBackground,
  Nothing as MiniMusicPlayer,
  Nothing as PexelsSettings,
}
