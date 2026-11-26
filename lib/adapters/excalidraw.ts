import type { VisualStyle } from '../visual-semantics'
import { approvedGeometryFits } from '../application-viewport'
import type { PositionedDiagramPlan } from '../diagram-plan'
import { DIAGRAM_STYLE } from '../diagram-style'
import { CanvasmithError } from '../errors'
import { GestureAdapter } from './gesture-adapter'
import type { DrawingAdapterFactory } from './types'

class ExcalidrawAdapter extends GestureAdapter {
  readonly id = 'excalidraw' as const
  protected override async activateTool(tool: 'selection' | 'rectangle' | 'arrow', signal: AbortSignal, style:VisualStyle='normal') {
    if (tool === 'rectangle') await this.prepareTextStyle(signal)
    if (tool !== 'selection') {
      // Deselect before setting defaults: never restyle a pre-existing selection.
      await this.deps.driver.key('Escape', 'Escape', signal)
      await this.deps.driver.key('Escape', 'Escape', signal)
    }
    await super.activateTool(tool, signal)
    if (tool !== 'selection') await this.deps.driver.configureStyle(tool, signal,style)
  }

  private async prepareTextStyle(signal: AbortSignal) {
    await this.deps.driver.key('Escape', 'Escape', signal)
    await this.deps.driver.key('Escape', 'Escape', signal)
    await this.deps.driver.key('t', 'KeyT', signal)
    await this.deps.driver.configureStyle('text', signal)
    await this.deps.driver.key('Escape', 'Escape', signal)
  }

  override async runConnectionFixture(signal: AbortSignal) {
    await this.deps.driver.prepareLayout([{id:'start',label:'Start'},{id:'finish',label:'Finish'}], signal)
    await this.prepareTextStyle(signal)
    return super.runConnectionFixture(signal)
  }

  override async applyDiagramPlan(plan: PositionedDiagramPlan, signal: AbortSignal) {
    // The debugger banner and native side panel resize the page asynchronously.
    // Wait for the actual content viewport to settle before checking approval.
    let context = await this.deps.observe()
    let stable = 0
    for(let i=0;i<12&&stable<3;i++){
      await new Promise(resolve=>setTimeout(resolve,100))
      if(signal.aborted)throw new CanvasmithError('cancelled','Run stopped before drawing.')
      const next=await this.deps.observe()
      stable=JSON.stringify(next.canvas)===JSON.stringify(context.canvas)?stable+1:0
      context=next
    }
    if(stable<3)throw new CanvasmithError('stale_context','The editor viewport is still resizing. Wait for it to settle and create a fresh plan.')
    if (!plan.renderContext || plan.renderContext.zoom !== 1 || context.zoom !== 1 ||
      context.contextToken !== plan.renderContext.contextToken || plan.renderContext.styleVersion !== DIAGRAM_STYLE.version) {
      throw new CanvasmithError('stale_context', 'Editor zoom or document changed after review. Create a fresh plan; the view must be confirmed at 100%.')
    }
    if (!approvedGeometryFits(plan,context)) throw new CanvasmithError('stale_context', 'Canvas bounds changed after review. Create a fresh plan.')
    await this.prepareTextStyle(signal)
    // Preserve the reviewed bounds as the reference throughout application.
    // Rebasing to the banner's smaller viewport would reject its later recovery.
    return super.applyDiagramPlan(plan, signal)
  }

  readonly shortcuts = {
    selection: { key: 'v', code: 'KeyV' },
    rectangle: { key: 'r', code: 'KeyR' },
    arrow: { key: 'a', code: 'KeyA' }
  } as const
}

export const createExcalidrawAdapter: DrawingAdapterFactory = deps => new ExcalidrawAdapter(deps)
