import { useEffect, useSyncExternalStore } from 'react'
import { ambient, SOUNDS, type SoundId } from './ambient'
import { useLocalStorage } from './useLocalStorage'

// Thay cho trình phát YouTube: cùng hình dạng dữ liệu để các phần khác của TanFlow (thanh sóng nhạc,
// chế độ tập trung) vẫn chạy, nhưng phát âm thanh tạo sẵn (./ambient).

export function useYouTubePlayer() {
  const [sound, setSound] = useLocalStorage<SoundId>('focusflow-ambient-sound', 'rain')
  const [volume, setVolumeStored] = useLocalStorage<number>('focusflow-ambient-volume', 50)
  const snap = useSyncExternalStore(ambient.subscribe, () => `${ambient.playing}|${ambient.sound}|${ambient.muted}`)
  const [playing, current, muted] = snap.split('|')

  // Lần đầu: lấy âm thanh và âm lượng đã lưu.
  useEffect(() => {
    if (!ambient.playing) ambient.sound = SOUNDS.some(s => s.id === sound) ? sound : 'rain'
    ambient.setVolume(volume)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Đổi bài từ nút Tiếp/Lùi thì nhớ lại lựa chọn.
  useEffect(() => {
    if (current !== sound) setSound(current as SoundId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])

  const info = SOUNDS.find(s => s.id === current) ?? SOUNDS[0]
  const name = document.documentElement.lang === 'en' ? info.en : info.vi
  const noop = () => {}

  return {
    isPlaying: playing === 'true',
    isPlayerReady: ambient.supported,
    volume,
    setVolume: (v: number) => {
      setVolumeStored(v)
      ambient.setVolume(v)
    },
    isMuted: muted === 'true',
    setIsMuted: (m: boolean) => ambient.setMuted(m),
    currentTrack: { id: info.id, name, videoId: '', thumbnail: '' },
    playlists: [] as never[],
    savedVideoId: '',
    setSavedVideoId: noop as (id: string) => void,
    setVideoAndPlay: noop as (id: string) => void,
    handlePlayPause: () => ambient.toggle(),
    handleNext: () => ambient.next(1),
    handlePrev: () => ambient.next(-1),
    autoPlay: false,
    setAutoPlay: noop as (a: boolean) => void,
    currentTime: 0,
    duration: 0,
    progress: 0,
    seekTo: noop as (s: number) => void,
    formatTime: (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`,
    error: ambient.supported ? null : 'unsupported',
    currentVideoTitle: name,
    currentTopic: info.id as string,
    searchAndPlayTopic: async (_topic: unknown) => {},
    isSearchingTopic: false,
    useVideoBackground: false,
    setUseVideoBackground: noop as (enabled: boolean) => void,
    videoQueue: [] as never[],
    currentQueueIndex: 0,
    /** Riêng bản artifact: chọn và phát một âm thanh. */
    playSound: (id: SoundId) => {
      setSound(id)
      ambient.play(id)
    },
  }
}
