// Test-only transport bridge. Uses the production layout, UI controller, adapter,
// and CDP driver against the real hosted editor; never bundled with the extension.
import { layoutDiagramPlan, type DiagramPlan, type PositionedDiagramPlan } from '../lib/diagram-plan'
import { normalizeEditorZoom, measureEditorLabels, readEditorZoom, configureEditorStyle, finishEditorStyle, checkEditorLabel } from '../lib/excalidraw-ui'
import { CdpInputDriver } from '../lib/input-driver'
import { createExcalidrawAdapter } from '../lib/adapters/excalidraw'
import type { ObservedContext } from '../lib/contracts'

declare global { interface Window { cdpCommand(method: string, params: object): Promise<unknown> } }
function observe(): ObservedContext {
  const r = document.querySelector('.excalidraw__canvas.interactive')!.getBoundingClientRect()
  return {editorId:'excalidraw',url:location.href,title:document.title,canvas:{x:r.x,y:r.y,width:r.width,height:r.height},zoom:readEditorZoom(),contextToken:String(performance.timeOrigin),viewport:{width:innerWidth,height:innerHeight,devicePixelRatio},controls:[]}
}
export async function prepare(plan: DiagramPlan) {
  await normalizeEditorZoom()
  const measurements = await measureEditorLabels(plan.nodes,plan.title,plan.sections)
  const context = observe()
  return layoutDiagramPlan(plan,context.canvas,{measurements,context})
}
export async function run(plan: PositionedDiagramPlan) {
  Object.assign(globalThis, {chrome:{
    debugger:{attach:async()=>{},detach:async()=>{},sendCommand:async(_target:unknown,method:string,params:object)=>window.cdpCommand(method,params)},
    tabs:{sendMessage:async(_id:number,message:{kind:string;tool:'rectangle'|'text'|'arrow'|'line';expected?:string;fontSize?:number;style?:import('../lib/visual-semantics').VisualStyle})=>{
      if(message.kind==='CONFIGURE_STYLE')return {ok:true,value:await configureEditorStyle(message.tool,message.style)}
      if(message.kind==='FINISH_STYLE'){finishEditorStyle();return {ok:true}}
      if(message.kind==='CHECK_LABEL')return {ok:checkEditorLabel(message.expected,message.fontSize)}
      throw new Error(`Unexpected message ${message.kind}`)
    }}
  }})
  const driver=new CdpInputDriver(1,async()=>{})
  await driver.attach()
  try {
    const adapter=createExcalidrawAdapter({driver,observe:async()=>observe(),setStage:()=>{}})
    return await adapter.applyDiagramPlan!(plan,new AbortController().signal)
  } finally {await driver.detach()}
}
