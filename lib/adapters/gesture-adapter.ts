import type { VisualStyle } from '../visual-semantics'
import { approvedGeometryFits } from '../application-viewport'
import type { EditorId, ObservedContext, Rect } from '../contracts'
import { type PositionedDiagramPlan } from '../diagram-plan'
import { CanvasmithError } from '../errors'
import { center } from '../input-driver'
import type { AdapterDependencies, DrawingAdapter, FixtureReceipt } from './types'

type Tool = 'selection' | 'rectangle' | 'arrow'

export abstract class GestureAdapter implements DrawingAdapter {
  abstract readonly id: EditorId
  abstract readonly shortcuts: Readonly<Record<Tool, { key: string; code: string }>>
  readonly capabilities = {
    operations: ['createShape', 'setLabel', 'moveShape', 'connectShapes', 'select'] as const,
    shapeKinds: ['rectangle', 'text', 'arrow'] as const,
    selection: 'observed' as const,
    readback: 'ui' as const
  }

  protected context?: ObservedContext
  constructor(protected readonly deps: AdapterDependencies) {}

  async attach() {
    const context = await this.deps.observe()
    if (context.editorId !== this.id) throw new CanvasmithError('unsupported_page', `Expected ${this.id}, found ${context.editorId}.`)
    this.context = context
    return context
  }

  async dispose() { /* The runtime owns the shared debugger attachment. */ }

  protected async activateTool(tool: Tool, signal: AbortSignal, _style:VisualStyle='normal') {
    const shortcut = this.shortcuts[tool]
    await this.deps.driver.key(shortcut.key, shortcut.code, signal)
  }

  protected fixtureRects(canvas: Rect) {
    const width = Math.min(180, Math.max(120, canvas.width * 0.18))
    const height = Math.min(96, Math.max(72, canvas.height * 0.13))
    const gap = Math.min(150, canvas.width * 0.12)
    const total = width * 2 + gap
    const x = Math.max(canvas.x + 36, canvas.x + (canvas.width - total) / 2)
    const y = Math.max(canvas.y + 90, canvas.y + canvas.height * 0.35)
    return {
      first: { x, y, width, height },
      second: { x: x + width + gap, y, width, height }
    }
  }

  protected async createLabeledRect(rect: Rect, label: string, signal: AbortSignal,style:VisualStyle='normal') {
    await this.activateTool('rectangle', signal,style)
    await this.deps.driver.drag(
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.width, y: rect.y + rect.height },
      signal,
      `Create ${label}`
    )
    // Transparent shape interiors are not selection hit targets in Excalidraw.
    // Select the right border, not the empty center (which deselects the new shape).
    await this.activateTool('selection', signal)
    await this.deps.driver.click({ x: rect.x + rect.width, y: rect.y + rect.height / 2 }, signal, `Select border of ${label}`)
    await this.deps.driver.key('Enter', 'Enter', signal)
    if (this.id === 'excalidraw') {
      try {
        await this.deps.driver.checkLabelEditor(signal)
      } catch (error) {
        if (signal.aborted || !(error instanceof CanvasmithError) || error.code !== 'verification_failed') throw error
        // A hand-drawn outline can miss the border hit target. Excalidraw's
        // native double-click inside a shape opens its associated text directly.
        await this.deps.driver.key('Escape', 'Escape', signal)
        await this.deps.driver.click(center(rect), signal, `Edit label of ${label}`, 2)
        await this.deps.driver.checkLabelEditor(signal)
      }
    }
    await this.deps.driver.typeText(label, signal, center(rect))
    if (this.id === 'excalidraw') await this.deps.driver.checkLabelEditor(signal, label)
    await this.deps.driver.key('Escape', 'Escape', signal)
  }

  private async createFreeText(rect:Rect,text:string,style:VisualStyle,signal:AbortSignal) {
    await this.deps.driver.key('Escape','Escape',signal)
    await this.deps.driver.key('Escape','Escape',signal)
    await this.deps.driver.key('t','KeyT',signal)
    await this.deps.driver.configureStyle('text',signal,style)
    const size=style==='title'?28:20
    await this.deps.driver.click({x:rect.x,y:rect.y+size/2},signal,text)
    await this.deps.driver.checkLabelEditor(signal,undefined,size)
    await this.deps.driver.typeText(text,signal)
    await this.deps.driver.checkLabelEditor(signal,text,size)
    await this.deps.driver.key('Escape','Escape',signal)
  }

  private async checkApplicationView(plan: PositionedDiagramPlan, signal: AbortSignal) {
    if(signal.aborted)throw new CanvasmithError('cancelled','Run stopped; partial output may remain.')
    const context = await this.deps.observe()
    if (!approvedGeometryFits(plan,context) || (plan.renderContext && (context.zoom !== plan.renderContext.zoom || context.contextToken !== plan.renderContext.contextToken))) {
      throw new CanvasmithError('stale_context','The editor view changed during drawing. Stopped; partial output may remain. Create a new plan for the current view.')
    }
  }

  async applyDiagramPlan(plan: PositionedDiagramPlan, signal: AbortSignal): Promise<FixtureReceipt> {
    const context = await this.deps.observe()
    // Use the same geometry policy before and during drawing. A late Chrome
    // banner animation must not reintroduce an exact-bounds check here.
    if (!approvedGeometryFits(plan, context)) throw new CanvasmithError('stale_context', 'The approved drawing no longer fits the canvas. Restore the reviewed window size or generate a new plan.')
    await this.deps.driver.key('Escape', 'Escape', signal)
    this.deps.setStage('drawing', `Creating ${plan.nodes.length} planned diagram nodes`)
    const before = await this.deps.driver.screenshotFingerprint()
    // Text goes first so section rectangles cannot capture headings as bound labels.
    for(const d of plan.decorations??[]){if(d.text){await this.checkApplicationView(plan,signal);await this.createFreeText(d.rect,d.text,d.visualStyle,signal)}}
    for(const n of plan.nodes.filter(n=>n.role==='annotation')){await this.checkApplicationView(plan,signal);await this.createFreeText(n.rect,n.displayLabel,'note',signal)}
    for(const d of plan.decorations??[]){if(d.kind==='section'){await this.checkApplicationView(plan,signal);await this.activateTool('rectangle',signal,'section');await this.deps.driver.key('Escape','Escape',signal);await this.deps.driver.key('Escape','Escape',signal);await this.deps.driver.key('l','KeyL',signal);await this.deps.driver.configureStyle('line',signal,'section');const r=d.rect;await this.deps.driver.polyline([{x:r.x,y:r.y},{x:r.x+r.width,y:r.y},{x:r.x+r.width,y:r.y+r.height},{x:r.x,y:r.y+r.height},{x:r.x,y:r.y}],signal,'Section boundary')}}
    for (const node of plan.nodes.filter(n=>n.role!=='annotation')) {
      await this.checkApplicationView(plan,signal)
      await this.createLabeledRect(node.rect, node.displayLabel, signal,node.visualStyle)
    }

    const nodes = new Map(plan.nodes.map(node => [node.id, node]))
    if (plan.edges.length) this.deps.setStage('drawing', `Connecting ${plan.edges.length} planned relationships`)
    for (const [index, edge] of plan.edges.entries()) {
      await this.checkApplicationView(plan,signal)
      const from = nodes.get(edge.from)!
      const to = nodes.get(edge.to)!
      await this.activateTool('arrow', signal,plan.edgeStyles?.[index])
      await this.deps.driver.polyline(
        plan.routes[index]!.points,
        signal,
        edge.label ? `Connect ${edge.label}` : `Connect ${from.label} to ${to.label}`
      )
    }

    await this.deps.driver.key('Escape', 'Escape', signal)
    await this.deps.driver.key('Escape', 'Escape', signal)
    this.deps.setStage('verifying', 'Checking the visible editor result')
    const changed = before !== await this.deps.driver.screenshotFingerprint()
    if (!changed) throw new CanvasmithError('verification_failed', 'The editor did not show a visible change. No semantic diagram claim was made.')
    return {
      verified: 'partial',
      limitations: ['Text editor values checked; committed canvas labels and arrow bindings are unverified.', 'Edge labels are not rendered. Excalidraw uses the rounded rectangle preset for nodes.'],
      changed,
      operations: ['createShape', 'setLabel', 'connectShapes'],
      undo: 'multiple-steps'
    }
  }

  async runConnectionFixture(signal: AbortSignal): Promise<FixtureReceipt> {
    this.deps.setStage('reading-selection', 'Reading the active editor and canvas bounds')
    const context = await this.deps.observe()
    if (this.context?.contextToken !== context.contextToken) this.context = context

    this.deps.setStage('planning-layout', 'Placing two labeled steps and one connector')
    const { first, second } = this.fixtureRects(context.canvas)
    const before = await this.deps.driver.screenshotFingerprint()

    this.deps.setStage('drawing', 'Creating native shapes through editor input')
    await this.createLabeledRect(first, 'Start', signal)
    await this.createLabeledRect(second, 'Finish', signal)

    await this.activateTool('arrow', signal)
    await this.deps.driver.drag(
      { x: first.x + first.width, y: first.y + first.height / 2 },
      { x: second.x, y: second.y + second.height / 2 },
      signal,
      'Connect shapes'
    )

    await this.activateTool('selection', signal)
    await this.deps.driver.drag(
      center(second),
      { x: center(second).x, y: center(second).y + 70 },
      signal,
      'Move Finish'
    )
    await this.deps.driver.click({ x: center(second).x, y: center(second).y + 70 }, signal, 'Select Finish')

    this.deps.setStage('verifying', 'Checking the visible editor result')
    const after = await this.deps.driver.screenshotFingerprint()
    const changed = before !== after
    await this.deps.driver.notify({ type: 'verify', x: center(second).x, y: center(second).y + 70, label: changed ? 'Visible change observed' : 'No visible change' })
    if (!changed) throw new CanvasmithError('verification_failed', 'The editor did not show a visible change. No semantic connector claim was made.')
    return {
      verified: 'ui-observation',
      changed,
      operations: ['createShape', 'setLabel', 'connectShapes', 'moveShape', 'select'],
      undo: 'multiple-steps'
    }
  }
}
