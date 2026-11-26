'use client'

import { getAssetUrls } from '@tldraw/assets/selfHosted'
import { getSnapshot, loadSnapshot, Tldraw, type Editor } from 'tldraw'
import { useEffect, useMemo, useRef } from 'react'

// Bản của components/create/tldraw-canvas.tsx cho artifact: phông, biểu tượng và bản dịch của tldraw
// nằm cạnh trang (thư mục tldraw/) thay vì tải từ cdn.tldraw.com (artifact chặn mọi trang ngoài).

export default function TldrawCanvas({
  snapshot,
  theme = 'dark',
  locale = 'en',
  onChange,
  onEditor,
  onLoadError,
}: {
  snapshot: unknown
  theme?: 'dark' | 'light'
  locale?: 'vi' | 'en'
  onChange: (snapshot: unknown) => void
  onEditor: (editor: Editor) => void
  onLoadError: () => void
}) {
  const unlisten = useRef<(() => void) | null>(null)
  const currentEditor = useRef<Editor | null>(null)
  const assetUrls = useMemo(() => getAssetUrls({ baseUrl: new URL('./tldraw', document.baseURI).href }), [])

  useEffect(() => () => unlisten.current?.(), [])

  useEffect(() => {
    if (currentEditor.current) {
      currentEditor.current.user.updateUserPreferences({ colorScheme: theme, locale })
    }
  }, [theme, locale])

  return (
    <Tldraw
      assetUrls={assetUrls}
      onMount={editor => {
        currentEditor.current = editor
        onEditor(editor)
        editor.user.updateUserPreferences({ colorScheme: theme, locale })
        if (snapshot) {
          try {
            loadSnapshot(editor.store, snapshot as Parameters<typeof loadSnapshot>[1])
          } catch {
            onLoadError()
          }
        }
        unlisten.current = editor.store.listen(() => onChange(getSnapshot(editor.store)), { scope: 'document', source: 'user' })
      }}
    />
  )
}
