import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measureLabel, DIAGRAM_STYLE, cssLengthToScene, sceneLengthToCss, cssLengthToDevice } from '../lib/diagram-style'
import { layoutDiagramPlan } from '../lib/diagram-plan'
import { createExcalidrawAdapter } from '../lib/adapters/excalidraw'
import type { AdapterDependencies } from '../lib/adapters/types'

const measure = (text:string) => [...text].reduce((sum,c)=>sum+(c==='W'?18:c==='i'?5:10),0)
const nodes=[{id:'a',label:'Queue'},{id:'b',label:'Notification preferences'},{id:'c',label:'Workers\n東京 café'}]
const graph={nodes,edges:[{from:'a',to:'b'},{from:'b',to:'c'}]}
const canvas={x:0,y:0,width:1435,height:933}
const metrics=Object.fromEntries(nodes.map(n=>[n.id,measureLabel(n.label,measure)]))

test('unit conversions separate scene, CSS and device pixels at all target zooms',()=>{
  for(const zoom of [.14,.5,1]){assert.equal(sceneLengthToCss(cssLengthToScene(20,zoom),zoom),20)}
  assert.equal(cssLengthToDevice(20,2),40)
  assert.throws(()=>cssLengthToScene(20,0))
})
test('measured wrapping preserves original labels and explicit paragraph breaks',()=>{
  const original='Receive notification and validate delivery preferences\n東京 café'
  const measured=measureLabel(original,measure)
  assert.equal(measured.originalText,original)
  assert.equal(measured.displayText.replace(/\s+/gu,' '),original.replace(/\s+/gu,' '))
  assert.ok(measured.displayText.endsWith('\n東京 café'))
  assert.ok(measured.textWidth<=DIAGRAM_STYLE.maxTextWidth)
})
test('actual glyph widths, multiline height, and independent padding drive node sizes',()=>{
  assert.ok(measureLabel('WWWWWW',measure).width>measureLabel('iiiiii',measure).width)
  const result=layoutDiagramPlan(graph,canvas,{measurements:metrics,context:{zoom:1,contextToken:'doc'}})
  assert.ok(result.nodes[0]!.rect.width<result.nodes[1]!.rect.width)
  assert.ok(result.nodes[2]!.rect.height>result.nodes[0]!.rect.height)
  for(const n of result.nodes){assert.equal(n.label,metrics[n.id]!.originalText);assert.ok(n.rect.width>=n.textMeasurement.textWidth+32);assert.ok(n.rect.height>=n.textMeasurement.textHeight+24)}
})
test('long identifiers are preserved and overflow fails at readable size',()=>{
  const label='W'.repeat(100),measurement=measureLabel(label,measure)
  assert.equal(measurement.displayText,label)
  assert.throws(()=>layoutDiagramPlan({nodes:[{id:'a',label}],edges:[]},canvas,{measurements:{a:measurement}}),/readable size/)
})
test('unknown/changed zoom is rejected before any drawing or style mutation',async()=>{
  for(const zoom of [null,undefined,.14,.5]){
    assert.throws(()=>layoutDiagramPlan(graph,canvas,{measurements:metrics,context:{zoom,contextToken:'doc'}}),/100%/)
    let mutations=0
    const adapter=createExcalidrawAdapter({observe:async()=>({canvas,zoom,contextToken:'doc'}),driver:{key:async()=>{mutations++},configureStyle:async()=>{mutations++}}} as unknown as AdapterDependencies)
    const plan=layoutDiagramPlan(graph,canvas,{measurements:metrics,context:{zoom:1,contextToken:'doc'}})
    await assert.rejects(adapter.applyDiagramPlan!(plan,new AbortController().signal),/zoom or document changed/)
    assert.equal(mutations,0)
  }
})
test('stale or missing measurements cannot be used',()=>{
  assert.throws(()=>layoutDiagramPlan(graph,canvas,{measurements:{a:metrics.a!}}),/Missing font measurement/)
  assert.throws(()=>layoutDiagramPlan({nodes:[{id:'a',label:'Different'}],edges:[]},canvas,{measurements:metrics}),/stale or invalid/)
})


test('changed document identity or preset revision invalidates approval before input',async()=>{
  for (const change of ['document','preset']) {
    let mutations=0
    const adapter=createExcalidrawAdapter({observe:async()=>({canvas,zoom:1,contextToken:change==='document'?'other':'doc'}),driver:{key:async()=>{mutations++},configureStyle:async()=>{mutations++}}} as unknown as AdapterDependencies)
    const plan=layoutDiagramPlan(graph,canvas,{measurements:metrics,context:{zoom:1,contextToken:'doc'}})
    if(change==='preset')plan.renderContext!.styleVersion='obsolete'
    await assert.rejects(adapter.applyDiagramPlan!(plan,new AbortController().signal),/zoom or document changed/)
    assert.equal(mutations,0)
  }
})

test('a zoom change during drawing stops before the next node',async()=>{
  let changed=false,draws=0
  const driver={key:async()=>{},configureStyle:async()=>{},drag:async()=>{draws++;changed=true},click:async()=>{},typeText:async()=>{},checkLabelEditor:async()=>{},screenshotFingerprint:async()=>'before'}
  const adapter=createExcalidrawAdapter({driver,observe:async()=>({editorId:'excalidraw',canvas,zoom:changed?.5:1,contextToken:'doc'}),setStage:()=>{}} as unknown as AdapterDependencies)
  const plan=layoutDiagramPlan(graph,canvas,{measurements:metrics,context:{zoom:1,contextToken:'doc'}})
  await assert.rejects(adapter.applyDiagramPlan!(plan,new AbortController().signal),/view changed during drawing/)
  assert.equal(draws,1)
})
