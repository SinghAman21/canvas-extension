import type { ObservedContext } from '../contracts'
import { CanvasmithError } from '../errors'
import { center } from '../input-driver'
import type { AdapterDependencies, DrawingAdapter, DrawingAdapterFactory } from './types'

class DrawioAdapter implements DrawingAdapter {
  readonly id = 'drawio' as const
  readonly capabilities = {
    operations: ['createShape', 'setLabel', 'moveShape', 'connectShapes', 'select'] as const,
    shapeKinds: ['rectangle', 'text', 'connector'] as const,
    selection: 'observed' as const,
    readback: 'ui' as const
  }
  private context?: ObservedContext
  constructor(private readonly deps: AdapterDependencies) {}
  async attach() { this.context = await this.deps.observe(); return this.context }
  async dispose() {}

  private control(pattern: RegExp) {
    const match = this.context?.controls.find(item => pattern.test(item.name))
    if (!match) throw new CanvasmithError('verification_failed', `draw.io control ${pattern} was not found. The adapter failed closed.`)
    return match
  }

  async runConnectionFixture(signal: AbortSignal) {
    this.deps.setStage('reading-selection', 'Reading draw.io canvas and visible tool controls')
    this.context = await this.deps.observe()
    const canvas = this.context.canvas
    const rectangle = this.control(/rectangle/i)
    const width = 160, height = 84, gap = 150
    const x = canvas.x + Math.max(60, (canvas.width - (width * 2 + gap)) / 2)
    const y = canvas.y + Math.max(100, canvas.height * 0.3)
    const first = { x, y, width, height }
    const second = { x: x + width + gap, y, width, height }
    const before = await this.deps.driver.screenshotFingerprint()

    this.deps.setStage('planning-layout', 'Placing two draw.io rectangles')
    this.deps.setStage('drawing', 'Dragging native shapes from the draw.io palette')
    for (const [rect, label] of [[first, 'Start'], [second, 'Finish']] as const) {
      await this.deps.driver.drag(center(rectangle.rect), center(rect), signal, `Create ${label}`)
      await this.deps.driver.click(center(rect), signal, `Label ${label}`, 2)
      await this.deps.driver.typeText(label, signal, center(rect))
      await this.deps.driver.key('Enter', 'Enter', signal, 2)
      await this.deps.driver.key('Escape', 'Escape', signal)
    }
    await this.deps.driver.drag(
      { x: first.x + first.width, y: first.y + first.height / 2 },
      { x: second.x, y: second.y + second.height / 2 },
      signal,
      'Connect shapes'
    )
    await this.deps.driver.drag(center(second), { x: center(second).x, y: center(second).y + 70 }, signal, 'Move Finish')
    await this.deps.driver.click({ x: center(second).x, y: center(second).y + 70 }, signal, 'Select Finish')

    this.deps.setStage('verifying', 'Checking the visible draw.io result')
    const changed = before !== await this.deps.driver.screenshotFingerprint()
    if (!changed) throw new CanvasmithError('verification_failed', 'draw.io did not show a visible change.')
    return { verified: 'ui-observation' as const, changed, operations: this.capabilities.operations, undo: 'multiple-steps' as const }
  }
}

export const createDrawioAdapter: DrawingAdapterFactory = deps => new DrawioAdapter(deps)
