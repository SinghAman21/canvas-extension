import { GestureAdapter } from './gesture-adapter'
import type { DrawingAdapterFactory } from './types'

class TldrawAdapter extends GestureAdapter {
  readonly id = 'tldraw' as const
  readonly shortcuts = {
    selection: { key: 'v', code: 'KeyV' },
    rectangle: { key: 'r', code: 'KeyR' },
    arrow: { key: 'a', code: 'KeyA' }
  } as const
}

export const createTldrawAdapter: DrawingAdapterFactory = deps => new TldrawAdapter(deps)
