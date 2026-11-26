// Âm thanh tập trung tạo ngay trong trình duyệt (Web Audio), thay cho nhạc YouTube vốn không phát
// được trong artifact. Không tải file nào, không cần mạng: mưa, sóng, gió, lửa, tiếng ồn trắng/hồng/nâu
// và một đoạn nhạc nền nhẹ tự sinh. Một bộ phát dùng chung cho cả trang nên đổi chế độ vẫn phát tiếp.

export type SoundId = 'rain' | 'waves' | 'wind' | 'fire' | 'pad' | 'brown' | 'pink' | 'white'

export const SOUNDS: { id: SoundId; vi: string; en: string }[] = [
  { id: 'rain', vi: 'Mưa', en: 'Rain' },
  { id: 'waves', vi: 'Sóng biển', en: 'Ocean waves' },
  { id: 'wind', vi: 'Gió', en: 'Wind' },
  { id: 'fire', vi: 'Lửa trại', en: 'Fireplace' },
  { id: 'pad', vi: 'Nhạc nền nhẹ', en: 'Soft pad' },
  { id: 'brown', vi: 'Tiếng ồn nâu', en: 'Brown noise' },
  { id: 'pink', vi: 'Tiếng ồn hồng', en: 'Pink noise' },
  { id: 'white', vi: 'Tiếng ồn trắng', en: 'White noise' },
]

type Voice = { stop(): void }
type Ctor = typeof AudioContext

function noiseBuffer(ctx: AudioContext, kind: 'white' | 'pink' | 'brown', seconds = 6): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      if (kind === 'white') d[i] = w * 0.5
      else if (kind === 'pink') {
        // Bộ lọc của Paul Kellet.
        b0 = 0.99886 * b0 + w * 0.0555179
        b1 = 0.99332 * b1 + w * 0.0750759
        b2 = 0.969 * b2 + w * 0.153852
        b3 = 0.8665 * b3 + w * 0.3104856
        b4 = 0.55 * b4 + w * 0.5329522
        b5 = -0.7616 * b5 - w * 0.016898
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
        b6 = w * 0.115926
      } else {
        last = (last + 0.02 * w) / 1.02
        d[i] = last * 3.5
      }
    }
    // Nối hai đầu cho mượt khi lặp.
    const fade = Math.min(2048, len >> 4)
    for (let i = 0; i < fade; i++) {
      const k = i / fade
      d[len - fade + i] = d[len - fade + i] * (1 - k) + d[i] * k
    }
  }
  return buf
}

function loop(ctx: AudioContext, buf: AudioBuffer): AudioBufferSourceNode {
  const s = ctx.createBufferSource()
  s.buffer = buf
  s.loop = true
  s.loopStart = 0.05
  s.loopEnd = buf.duration - 0.05
  return s
}

/** Dao động chậm (LFO) cộng vào một tham số: base ± depth. */
function lfo(ctx: AudioContext, param: AudioParam, freq: number, base: number, depth: number): OscillatorNode {
  param.value = base
  const o = ctx.createOscillator()
  o.frequency.value = freq
  const g = ctx.createGain()
  g.gain.value = depth
  o.connect(g).connect(param)
  o.start()
  return o
}

function build(ctx: AudioContext, out: AudioNode, id: SoundId): Voice {
  const nodes: AudioScheduledSourceNode[] = []
  const timers: ReturnType<typeof setTimeout>[] = []
  const start = (n: AudioScheduledSourceNode) => {
    n.start()
    nodes.push(n)
    return n
  }
  const done: Voice = {
    stop() {
      timers.forEach(clearTimeout)
      nodes.forEach(n => {
        try {
          n.stop()
        } catch {
          /* đã dừng */
        }
      })
    },
  }

  if (id === 'white' || id === 'pink' || id === 'brown') {
    const g = ctx.createGain()
    g.gain.value = id === 'white' ? 0.35 : 0.8
    start(loop(ctx, noiseBuffer(ctx, id))).connect(g).connect(out)
    return done
  }

  if (id === 'rain') {
    const hiss = loop(ctx, noiseBuffer(ctx, 'pink'))
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 500
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 7000
    const g = ctx.createGain()
    g.gain.value = 0.7
    start(hiss).connect(hp).connect(lp).connect(g).connect(out)
    const rumble = loop(ctx, noiseBuffer(ctx, 'brown'))
    const rg = ctx.createGain()
    rg.gain.value = 0.35
    start(rumble).connect(rg).connect(out)
    nodes.push(lfo(ctx, g.gain, 0.07, 0.65, 0.1))
    // Giọt mưa rơi lộp độp.
    const white = noiseBuffer(ctx, 'white', 1)
    const drop = () => {
      const s = ctx.createBufferSource()
      s.buffer = white
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 2500 + Math.random() * 3500
      bp.Q.value = 3
      const e = ctx.createGain()
      const t = ctx.currentTime
      e.gain.setValueAtTime(0, t)
      e.gain.linearRampToValueAtTime(0.25 + Math.random() * 0.35, t + 0.003)
      e.gain.exponentialRampToValueAtTime(0.0001, t + 0.04 + Math.random() * 0.05)
      s.connect(bp).connect(e).connect(out)
      s.start(t, Math.random() * 0.8, 0.12)
      timers.push(setTimeout(drop, 25 + Math.random() * 110))
    }
    drop()
    return done
  }

  if (id === 'waves') {
    const src = loop(ctx, noiseBuffer(ctx, 'brown', 8))
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    const g = ctx.createGain()
    start(src).connect(lp).connect(g).connect(out)
    nodes.push(lfo(ctx, lp.frequency, 0.09, 900, 650))
    nodes.push(lfo(ctx, g.gain, 0.09, 0.7, 0.55))
    const foam = loop(ctx, noiseBuffer(ctx, 'pink'))
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 2500
    const fg = ctx.createGain()
    start(foam).connect(hp).connect(fg).connect(out)
    nodes.push(lfo(ctx, fg.gain, 0.09, 0.08, 0.08))
    return done
  }

  if (id === 'wind') {
    const src = loop(ctx, noiseBuffer(ctx, 'pink', 8))
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 0.9
    const g = ctx.createGain()
    start(src).connect(bp).connect(g).connect(out)
    nodes.push(lfo(ctx, bp.frequency, 0.05, 600, 350))
    nodes.push(lfo(ctx, g.gain, 0.13, 0.9, 0.45))
    return done
  }

  if (id === 'fire') {
    const src = loop(ctx, noiseBuffer(ctx, 'brown'))
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 600
    const g = ctx.createGain()
    g.gain.value = 0.9
    start(src).connect(lp).connect(g).connect(out)
    nodes.push(lfo(ctx, g.gain, 0.3, 0.85, 0.2))
    const white = noiseBuffer(ctx, 'white', 1)
    const crackle = () => {
      const n = Math.random() < 0.25 ? 3 : 1
      for (let i = 0; i < n; i++) {
        const s = ctx.createBufferSource()
        s.buffer = white
        const hp = ctx.createBiquadFilter()
        hp.type = 'highpass'
        hp.frequency.value = 1200 + Math.random() * 2500
        const e = ctx.createGain()
        const t = ctx.currentTime + i * 0.02
        e.gain.setValueAtTime(0, t)
        e.gain.linearRampToValueAtTime(0.2 + Math.random() * 0.6, t + 0.002)
        e.gain.exponentialRampToValueAtTime(0.0001, t + 0.01 + Math.random() * 0.03)
        s.connect(hp).connect(e).connect(out)
        s.start(t, Math.random() * 0.8, 0.06)
      }
      timers.push(setTimeout(crackle, 60 + Math.random() * 420))
    }
    crackle()
    return done
  }

  // pad: hợp âm êm thay đổi chậm, có tiếng vọng nhẹ.
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1400
  const delay = ctx.createDelay(1)
  delay.delayTime.value = 0.38
  const fb = ctx.createGain()
  fb.gain.value = 0.38
  const wet = ctx.createGain()
  wet.gain.value = 0.35
  lp.connect(out)
  lp.connect(delay)
  delay.connect(fb).connect(delay)
  delay.connect(wet).connect(out)
  // Cmaj9 - Am9 - Fmaj7(#11) - G6/9 (tần số Hz)
  const CHORDS = [
    [130.81, 196.0, 246.94, 293.66, 329.63],
    [110.0, 164.81, 196.0, 246.94, 261.63],
    [87.31, 174.61, 220.0, 261.63, 329.63],
    [98.0, 146.83, 196.0, 220.0, 293.66],
  ]
  let idx = 0
  const play = () => {
    const t = ctx.currentTime
    const dur = 9
    for (const f of CHORDS[idx % CHORDS.length]) {
      for (const detune of [-5, 5]) {
        const o = ctx.createOscillator()
        o.type = detune < 0 ? 'triangle' : 'sine'
        o.frequency.value = f
        o.detune.value = detune
        const e = ctx.createGain()
        e.gain.setValueAtTime(0, t)
        e.gain.linearRampToValueAtTime(0.045, t + 2.5)
        e.gain.setValueAtTime(0.045, t + dur - 2.5)
        e.gain.linearRampToValueAtTime(0, t + dur + 1)
        o.connect(e).connect(lp)
        o.start(t)
        o.stop(t + dur + 1.2)
        nodes.push(o)
        o.onended = () => {
          const i = nodes.indexOf(o)
          if (i >= 0) nodes.splice(i, 1)
        }
      }
    }
    idx++
    timers.push(setTimeout(play, (dur - 1.5) * 1000))
  }
  play()
  return done
}

class Ambient {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private voice: Voice | null = null
  private listeners = new Set<() => void>()
  sound: SoundId = 'rain'
  playing = false
  volume = 50
  muted = false

  get supported() {
    return typeof window !== 'undefined' && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext)
  }

  subscribe = (cb: () => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  private emit() {
    this.listeners.forEach(l => l())
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx
    if (!this.supported) return null
    const C: Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: Ctor }).webkitAudioContext
    this.ctx = new C()
    this.master = this.ctx.createGain()
    this.master.connect(this.ctx.destination)
    this.applyVolume()
    return this.ctx
  }

  private applyVolume() {
    if (!this.ctx || !this.master) return
    const v = this.muted ? 0 : (this.volume / 100) ** 2
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08)
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(100, v))
    this.applyVolume()
    this.emit()
  }
  setMuted(m: boolean) {
    this.muted = m
    this.applyVolume()
    this.emit()
  }

  /** Phải gọi từ một cú bấm (trình duyệt chỉ cho phát tiếng sau khi người dùng tương tác). */
  play(id: SoundId = this.sound) {
    const ctx = this.ensure()
    if (!ctx || !this.master) return
    void ctx.resume()
    this.voice?.stop()
    this.sound = id
    this.voice = build(ctx, this.master, id)
    this.playing = true
    this.emit()
  }

  pause() {
    this.voice?.stop()
    this.voice = null
    this.playing = false
    this.emit()
  }

  toggle() {
    if (this.playing) this.pause()
    else this.play()
  }

  next(step = 1) {
    const i = SOUNDS.findIndex(s => s.id === this.sound)
    const id = SOUNDS[(i + step + SOUNDS.length) % SOUNDS.length].id
    if (this.playing) this.play(id)
    else {
      this.sound = id
      this.emit()
    }
  }
}

export const ambient = new Ambient()
