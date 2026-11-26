import { AudioLines, ChevronDown, ChevronUp, Pause, Play, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { SOUNDS } from './ambient'
import type { useYouTubePlayer } from './useYouTubePlayer'

// Thẻ "Âm thanh tập trung" thay cho thẻ nhạc YouTube: chọn mưa, sóng, gió, lửa, nhạc nền nhẹ hoặc
// tiếng ồn; âm lượng; phát/dừng. Cùng kiểu thẻ kính mờ như các thẻ khác của TanFlow.

type Props = ReturnType<typeof useYouTubePlayer> & {
  isExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}

export function YouTubePlayer(p: Props) {
  const vi = document.documentElement.lang !== 'en'
  const [localExpanded, setLocalExpanded] = useState(true)
  const isExpanded = p.isExpanded ?? localExpanded
  const setExpanded = (v: boolean) => (p.onExpandedChange ? p.onExpandedChange(v) : setLocalExpanded(v))

  if (!p.isPlayerReady) {
    return (
      <div className="w-full glass-effect rounded-2xl p-4">
        <p className="text-sm text-muted-foreground">{vi ? 'Trình duyệt này không phát được âm thanh tạo sẵn.' : "This browser can't play generated sound."}</p>
      </div>
    )
  }

  const playButton = (
    <Button
      variant="ghost"
      size="icon"
      onClick={p.handlePlayPause}
      className="h-9 w-9 rounded-full shrink-0"
      aria-label={p.isPlaying ? (vi ? 'Dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
    >
      {p.isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
    </Button>
  )

  return (
    <div className="w-full glass-effect rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AudioLines className="h-5 w-5 text-primary" strokeWidth={1.5} />
          <span className="font-medium">{vi ? 'Âm thanh tập trung' : 'Focus sounds'}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setExpanded(!isExpanded)} className="text-xs h-8 px-2" aria-label={isExpanded ? (vi ? 'Thu gọn' : 'Collapse') : vi ? 'Mở rộng' : 'Expand'}>
          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>
      </div>

      {!isExpanded ? (
        <div className="flex items-center gap-3">
          {playButton}
          <p className="flex-1 min-w-0 text-sm truncate">{p.currentTrack.name}</p>
          <Button variant="ghost" size="icon" onClick={p.handleNext} className="h-8 w-8 rounded-full shrink-0" aria-label={vi ? 'Âm thanh tiếp' : 'Next sound'}>
            <SkipForward className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={vi ? 'Chọn âm thanh' : 'Choose a sound'}>
            {SOUNDS.map(s => {
              const active = p.currentTopic === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active && p.isPlaying}
                  onClick={() => (active && p.isPlaying ? p.handlePlayPause() : p.playSound(s.id))}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                    active ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                  )}
                >
                  <span className="truncate">{vi ? s.vi : s.en}</span>
                  {active && p.isPlaying && <span className="h-2 w-2 shrink-0 rounded-full bg-primary animate-pulse" aria-hidden="true" />}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-3">
            {playButton}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => p.setIsMuted(!p.isMuted)}
              className="h-8 w-8 rounded-full shrink-0"
              aria-label={p.isMuted ? (vi ? 'Bật tiếng' : 'Unmute') : vi ? 'Tắt tiếng' : 'Mute'}
            >
              {p.isMuted || p.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
            <Slider value={[p.volume]} max={100} step={1} onValueChange={([v]) => p.setVolume(v)} className="flex-1" aria-label={vi ? 'Âm lượng' : 'Volume'} />
            <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{p.volume}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {vi ? 'Âm thanh được tạo ngay trên máy, không cần mạng. Vẫn phát khi bạn chuyển sang Viết hay Vẽ.' : 'Sound is generated on your device, no internet needed. It keeps playing when you switch to Write or Create.'}
          </p>
        </>
      )}
    </div>
  )
}
