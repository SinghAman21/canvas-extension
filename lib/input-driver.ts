import type { VisualStyle } from './visual-semantics'
import type { LabelMeasurement } from './diagram-style'
import type { CursorEvent, Rect, ObservedContext } from './contracts'
import { CanvasmithError } from './errors'

type Point = { x: number; y: number }

const delay = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new CanvasmithError('cancelled', 'Run stopped.'))
  const abort = () => {
    clearTimeout(timer)
    reject(new CanvasmithError('cancelled', 'Run stopped.'))
  }
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', abort)
    resolve()
  }, ms)
  signal?.addEventListener('abort', abort, { once: true })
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
    try { await this.command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...this.cursor, button: 'left', buttons: 0, clickCount: 1 }) } catch { /* best effort */ }
    this.attached = false
    try { await chrome.debugger.detach({ tabId: this.tabId }) } catch { /* already detached */ }
  }

  private async command(method: string, params: Record<string, unknown>) {
    if (!this.attached) throw new CanvasmithError('debugger_detached', 'Browser control is no longer attached.')
    return chrome.debugger.sendCommand({ tabId: this.tabId }, method, params)
  }

  async moveTo(point: Point, signal: AbortSignal, label?: string, modifiers = 0) {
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
      await this.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers })
      if (!this.fast) await delay(8, signal)
    }
    this.cursor = point
  }

  async click(point: Point, signal: AbortSignal, label?: string, clickCount = 1, modifiers = 0) {
    await this.moveTo(point, signal, label, modifiers)
    await this.onCursor({ type: 'down', ...point, label })
    await this.command('Input.dispatchMouseEvent', {
      type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount, modifiers
    })
    await delay(this.fast ? 12 : 45, signal)
    await this.onCursor({ type: 'up', ...point, label })
    await this.command('Input.dispatchMouseEvent', {
      type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount, modifiers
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

  async polyline(points: Point[], signal: AbortSignal, label?: string) {
    if (points.length < 2) throw new CanvasmithError('invalid_plan', 'Connector has no endpoints.')
    // Excalidraw's arrow tool accepts click vertices, then Enter commits the line.
    for (const point of points) await this.click(point, signal, label)
    await this.key('Enter', 'Enter', signal)
    await this.key('Escape', 'Escape', signal)
  }

  async key(key: string, code: string, signal: AbortSignal, modifiers = 0) {
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    const windowsVirtualKeyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ Enter: 13, Escape: 27, Tab: 9, Backspace: 8, End: 35 } as Record<string, number>)[key]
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

  async prepareLayout(nodes: Array<{ id: string; label: string }>, signal: AbortSignal) {
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    const result = await chrome.tabs.sendMessage(this.tabId, { target: 'content', kind: 'PREPARE_LAYOUT', nodes }, { frameId: 0 }) as {ok: boolean; value?: {context: ObservedContext; measurements: Record<string, LabelMeasurement>}; error?: string}
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    if (!result.ok || !result.value) throw new CanvasmithError('verification_failed', result.error ?? 'Could not prepare editor zoom and fonts.')
    return result.value
  }

  async configureStyle(tool: 'rectangle' | 'text' | 'arrow' | 'line', signal: AbortSignal, style:VisualStyle='normal') {
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    const response = await chrome.tabs.sendMessage(this.tabId, { target: 'content', kind: 'CONFIGURE_STYLE', tool, style }, { frameId: 0 })
    if (!response?.ok) throw new CanvasmithError('verification_failed', response?.error ?? 'Could not configure editor style.')
    if (response.value.opacity !== 100) {
      await this.click(response.value.opacityPoint, signal)
      await this.key('End', 'End', signal)
    }
    if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped.')
    const confirmed = await chrome.tabs.sendMessage(this.tabId, { target: 'content', kind: 'FINISH_STYLE' }, { frameId: 0 })
    if (!confirmed?.ok) throw new CanvasmithError('verification_failed', confirmed?.error ?? 'Editor style was not confirmed.')
  }

  async checkLabelEditor(signal: AbortSignal, expected?: string, fontSize:number=20) {
    for (let attempt = 0; attempt < 15; attempt++) {
      if (signal.aborted) throw new CanvasmithError('cancelled', 'Run stopped; partial drawing may remain.')
      const result = await chrome.tabs.sendMessage(this.tabId, { target: 'content', kind: 'CHECK_LABEL', expected, fontSize })
      if (result?.ok) return
      await delay(100, signal)
    }
    throw new CanvasmithError('verification_failed', expected === undefined
      ? 'The shape text editor did not open. Stopped before typing; partial shapes may remain.'
      : 'The text editor did not contain the intended label. Stopped; partial output may remain.')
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
