import type { EditorId } from '../contracts'
import { CanvasmithError } from '../errors'
import { createDrawioAdapter } from './drawio'
import { createExcalidrawAdapter } from './excalidraw'
import { createTldrawAdapter } from './tldraw'
import type { AdapterDependencies, DrawingAdapterFactory } from './types'

export const drawingAdapters: ReadonlyMap<EditorId, DrawingAdapterFactory> = new Map([
  ['excalidraw', createExcalidrawAdapter],
  ['tldraw', createTldrawAdapter],
  ['drawio', createDrawioAdapter]
])

export function createDrawingAdapter(editorId: EditorId, deps: AdapterDependencies) {
  const factory = drawingAdapters.get(editorId)
  if (!factory) throw new CanvasmithError('unsupported_page', `No adapter is registered for ${editorId}.`)
  return factory(deps)
}
