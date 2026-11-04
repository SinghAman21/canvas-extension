import { GestureAdapter } from './gesture-adapter'
import type { DrawingAdapterFactory } from './types'

class ExcalidrawAdapter extends GestureAdapter {
  readonly id = 'excalidraw' as const
  readonly shortcuts = {
    selection: { key: 'v', code: 'KeyV' },
    rectangle: { key: 'r', code: 'KeyR' },
    arrow: { key: 'a', code: 'KeyA' }
  } as const
}

export const createExcalidrawAdapter: DrawingAdapterFactory = deps => new ExcalidrawAdapter(deps)
