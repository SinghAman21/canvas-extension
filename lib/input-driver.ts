import type { CursorEvent, Rect } from './contracts'
import { CanvasmithError } from './errors'

type Point = { x: number; y: number }

const delay = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new CanvasmithError('cancelled', 'Run stopped.'))
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => {
    clearTimeout(timer)
    reject(new CanvasmithError('cancelled', 'Run stopped.'))
  }, { once: true })
})

export class CdpInputDriver {
  private attached = false
  private cursor: Point = { x: 24, y: 24 }

  constructor(
    readonly tabId: number,
    private readonly onCursor: (event: CursorEvent) => Promise<void>,
    private readonly fast = false
  ) {}

  get isAttached() { return this.attached }

  async attach() {
    if (this.attached) return
    await chrome.debugger.attach({ tabId: this.tabId }, '1.3')
    this.attached = true
  }

  markDetached() { this.attached = false }

  async detach() {
    if (!this.attached) return
    this.attached = false
    try { await chrome.debugger.detach({ tabId: this.tabId }) } catch { /* already detached */ }
  }

  private async command(method: string, params: Record<string, unknown>) {
    if (!this.attached) throw new CanvasmithError('debugger_detached', 'Browser control is no longer attached.')
    return chrome.debugger.sendCommand({ tabId: this.tabId }, method, params)
  }

  async moveTo(point: Point, signal: AbortSignal, label?: string) {
    const start = this.cursor
    const distance = Math.hypot(point.x - start.x, point.y - start.y)
    const steps = this.fast ? 1 : Math.max(4, Math.min(24, Math.ceil(distance / 32)))
    for (let index = 1; index <= steps; index++) {
      if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
      const t = index / steps
      const eased = 1 - Math.pow(1 - t, 3)
      const x = start.x + (point.x - start.x) * eased
      const y = start.y + (point.y - start.y) * eased
      await this.onCursor({ type: 'move', x, y, label })
      await this.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
      if (!this.fast) await delay(8, signal)
    }
    this.cursor = point
  }

  async click(point: Point, signal: AbortSignal, label?: string, clickCount = 1) {
    await this.moveTo(point, signal, label)
    await this.onCursor({ type: 'down', ...point, label })
    await this.command('Input.dispatchMouseEvent', {
      type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount
    })
    await delay(this.fast ? 12 : 45, signal)
    await this.onCursor({ type: 'up', ...point, label })
    await this.command('Input.dispatchMouseEvent', {
      type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount
    })
    await delay(this.fast ? 20 : 80, signal)
  }

  async drag(from: Point, to: Point, signal: AbortSignal, label?: string) {
    await this.moveTo(from, signal, label)
    await this.onCursor({ type: 'down', ...from, label })
    await this.command('Input.dispatchMouseEvent', {
      type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1
    })
    const steps = this.fast ? 4 : 18
    for (let index = 1; index <= steps; index++) {
      if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
      const t = index / steps
      const x = from.x + (to.x - from.x) * t
      const y = from.y + (to.y - from.y) * t
      await this.onCursor({ type: 'move', x, y, label })
      await this.command('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x, y, button: 'left', buttons: 1
      })
      if (!this.fast) await delay(12, signal)
    }
    await this.onCursor({ type: 'up', ...to, label })
    await this.command('Input.dispatchMouseEvent', {
      type: 'mouseReleased', ...to, button: 'left', buttons: 0, clickCount: 1
    })
    this.cursor = to
    await delay(this.fast ? 25 : 120, signal)
  }

  async key(key: string, code: string, signal: AbortSignal, modifiers = 0) {
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    const windowsVirtualKeyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : undefined
    await this.command('Input.dispatchKeyEvent', {
      type: 'keyDown', key, code, modifiers, windowsVirtualKeyCode
    })
    await this.command('Input.dispatchKeyEvent', {
      type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode
    })
    await delay(this.fast ? 20 : 70, signal)
  }

  async typeText(text: string, signal: AbortSignal, point = this.cursor) {
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    await this.onCursor({ type: 'typing', ...point, label: text })
    await this.command('Input.insertText', { text })
    await delay(this.fast ? 25 : 100, signal)
  }

  async screenshotFingerprint() {
    const response = await this.command('Page.captureScreenshot', {
      format: 'jpeg', quality: 30, fromSurface: true, captureBeyondViewport: false
    }) as { data?: string } | undefined
    const value = response?.data ?? ''
    let hash = 2166136261
    for (let index = 0; index < value.length; index += 97) {
      hash ^= value.charCodeAt(index)
      hash = Math.imul(hash, 16777619)
    }
    return `${value.length}:${hash >>> 0}`
  }

  async notify(event: CursorEvent) {
    await this.onCursor(event)
  }
}

export const center = (rect: Rect): Point => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2
})
