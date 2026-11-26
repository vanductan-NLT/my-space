// Cài My Space thành ứng dụng máy tính (cửa sổ riêng, biểu tượng riêng) qua ứng dụng Claude trên máy tính.
// Ngoài ứng dụng Claude (trình duyệt, điện thoại) state() đọc "unavailable".

export type InstallState = 'available' | 'installed' | 'unavailable'

type Desktop = {
  install: { state(): Promise<InstallState>; request(): Promise<'installed' | 'cancelled' | 'unavailable' | 'failed'> }
  app?: { dock?: { setIcon(png: string): Promise<{ written: boolean }> } }
}

let cached: Promise<Desktop | null> | null = null
export function getDesktop(): Promise<Desktop | null> {
  cached ??= (async () => {
    try {
      return ((await window.claude?.use('desktop')) as Desktop | null) ?? null
    } catch {
      return null
    }
  })()
  return cached
}

export async function installState(): Promise<InstallState> {
  try {
    return (await (await getDesktop())?.install.state()) ?? 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** Gọi thẳng từ cú bấm. */
export async function requestInstall() {
  const d = await getDesktop()
  if (!d) return 'unavailable' as const
  try {
    return await d.install.request()
  } catch {
    return 'failed' as const
  }
}

/** Biểu tượng ứng dụng: linh vật xanh của My Space trên nền tối bo góc. */
function drawIcon(): string {
  const size = 256
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const r = 56
  g.fillStyle = '#121614'
  g.beginPath()
  g.moveTo(r, 0)
  g.arcTo(size, 0, size, size, r)
  g.arcTo(size, size, 0, size, r)
  g.arcTo(0, size, 0, 0, r)
  g.arcTo(0, 0, size, 0, r)
  g.closePath()
  g.fill()
  g.fillStyle = '#7fe0a8'
  g.beginPath()
  g.arc(128, 128, 84, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#0f1f17'
  for (const x of [104, 152]) {
    const w = 18
    const h = 44
    g.beginPath()
    g.roundRect(x - w / 2, 128 - h / 2, w, h, w / 2)
    g.fill()
  }
  return c.toDataURL('image/png')
}

/** Trong cửa sổ ứng dụng đã cài: đặt biểu tượng riêng. */
export async function applyAppIcon() {
  try {
    const d = await getDesktop()
    if (d?.app?.dock) await d.app.dock.setIcon(drawIcon())
  } catch {
    /* không quan trọng */
  }
}
