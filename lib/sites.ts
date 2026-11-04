import type { EditorId } from './contracts'

export function identifyEditor(url: string): EditorId | undefined {
  const host = new URL(url).hostname
  if (host === 'excalidraw.com') return 'excalidraw'
  if (host === 'tldraw.com' || host === 'www.tldraw.com') return 'tldraw'
  if (host === 'app.diagrams.net') return 'drawio'
  return undefined
}

export function isSupportedUrl(url?: string): url is string {
  if (!url) return false
  try { return identifyEditor(url) !== undefined } catch { return false }
}
