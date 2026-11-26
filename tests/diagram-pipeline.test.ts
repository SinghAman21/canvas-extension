import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDiagramPlan, layoutDiagramPlan as layout, routeBetween, segmentHitsRect, segmentsCross } from '../lib/diagram-plan'
import { createExcalidrawAdapter } from '../lib/adapters/excalidraw'
import type { AdapterDependencies } from '../lib/adapters/types'
const layoutDiagramPlan: typeof layout = (plan, canvas, options) => layout(plan, canvas, options ?? {context:{zoom:1,contextToken:'test'}})
const canvas = { x: 0, y: 0, width: 1600, height: 1000 }
const nodes = ['a','b','c','d','e','f'].map(id => ({ id, label: id.toUpperCase() }))
const plan = (edges: Array<{from: string; to: string}>, ns = nodes) => parseDiagramPlan({ nodes: ns, edges })
test('duplicate IDs, unknown endpoints, self edges and duplicate edges fail', () => {
  assert.throws(() => plan([], [nodes[0]!, nodes[0]!]), /duplicate node/)
  for (const edges of [[{from:'a',to:'missing'}], [{from:'a',to:'a'}], [{from:'a',to:'b'},{from:'a',to:'b'}]]) assert.throws(() => plan(edges))
})
test('six-node branched cycle retains and routes the backward edge', () => {
  const p = plan([{from:'a',to:'b'},{from:'b',to:'c'},{from:'b',to:'d'},{from:'c',to:'e'},{from:'d',to:'e'},{from:'e',to:'f'},{from:'e',to:'b'}])
  const result = layoutDiagramPlan(p, canvas)
  assert.equal(result.routes.length,p.edges.length)
  for (const [i,r] of result.routes.entries()) for (const n of result.nodes) {
    for (let j=1;j<r.points.length;j++) {
      if ((n.id===p.edges[i]!.from&&j===1)||(n.id===p.edges[i]!.to&&j===r.points.length-1))continue
      assert.equal(segmentHitsRect(r.points[j-1]!,r.points[j]!,n.rect),false)
    }
  }
})
test('deterministic branched flow fits with obstacle-free routes', () => {
  const p = plan([{from:'a',to:'b'},{from:'a',to:'c'},{from:'b',to:'d'},{from:'c',to:'d'}], nodes.slice(0,4))
  const result = layoutDiagramPlan(p, canvas)
  assert.deepEqual(result, layoutDiagramPlan(p, canvas))
  for (const n of result.nodes) { assert.ok(n.rect.x >= 0 && n.rect.y >= 0); assert.ok(n.rect.x+n.rect.width <= canvas.width && n.rect.y+n.rect.height <= canvas.height) }
  for (const [i,r] of result.routes.entries()) for (const n of result.nodes) if (![p.edges[i]!.from,p.edges[i]!.to].includes(n.id)) r.points.slice(1).forEach((point,j)=>assert.equal(segmentHitsRect(r.points[j]!,point,n.rect),false))
})
test('small viewport and long labels fail rather than clipping', () => {
  assert.throws(() => layoutDiagramPlan(plan([]), {...canvas,width:200}), /readable size/)
  assert.throws(() => layoutDiagramPlan(plan([], [{id:'a',label:'W'.repeat(120)}]), canvas), /readable size/)
})
test('backward ports face left; vertical ports face down', () => {
  const a = {x:300,y:0,width:100,height:80}, b = {x:0,y:0,width:100,height:80}
  assert.deepEqual(routeBetween(a,b), {from:{x:300,y:40},to:{x:100,y:40}})
  assert.deepEqual(routeBetween(b,{...b,y:200}), {from:{x:50,y:80},to:{x:50,y:200}})
})
test('crossings, overlapping segments and obstacles detected', () => {
  assert.ok(segmentsCross({x:0,y:0},{x:100,y:100},{x:0,y:100},{x:100,y:0}))
  assert.ok(segmentsCross({x:0,y:0},{x:100,y:0},{x:20,y:0},{x:120,y:0}))
  assert.ok(segmentHitsRect({x:0,y:50},{x:200,y:50},{x:50,y:0,width:50,height:100}))
  // A transitive edge obstructed in one orientation may fit safely in a folded layout.
  const result = layoutDiagramPlan(plan([{from:'a',to:'b'},{from:'b',to:'c'},{from:'a',to:'c'}],nodes.slice(0,3)), canvas)
  for (const [i,r] of result.routes.entries()) for (const n of result.nodes) if (![result.edges[i]!.from,result.edges[i]!.to].includes(n.id)) r.points.slice(1).forEach((point,j)=>assert.equal(segmentHitsRect(r.points[j]!,point,n.rect),false))
})
function adapter(fail = false) {
  const driver = { key:async()=>{}, drag:async()=>{},polyline:async()=>{}, click:async()=>{}, typeText:async()=>{}, configureStyle:async()=>{},checkLabelEditor:async()=>{if(fail) throw new Error('label missing')}, screenshotFingerprint:async()=>String(++count) }
  let count = 0
  return createExcalidrawAdapter({driver,observe:async()=>({editorId:'excalidraw',canvas,zoom:1,contextToken:'test'}),setStage:()=>{}} as unknown as AdapterDependencies)
}
test('changed screenshot never yields verified diagram', async () => {
  const result = await adapter().applyDiagramPlan!(layoutDiagramPlan(plan([],nodes.slice(0,1)),canvas),new AbortController().signal)
  assert.equal(result.verified,'partial')
})
test('missing text editor fails application', async () => {
  await assert.rejects(adapter(true).applyDiagramPlan!(layoutDiagramPlan(plan([],nodes.slice(0,1)),canvas),new AbortController().signal), /label missing/)
})

import { CdpInputDriver } from '../lib/input-driver'
test('cancelled input stops before dispatch and detached input fails explicitly', async () => {
  const driver = new CdpInputDriver(1, async () => {})
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(driver.key('Enter','Enter',controller.signal), /stopped/)
  await assert.rejects(driver.key('Enter','Enter',new AbortController().signal), /no longer attached/)
})
test('changed viewport fails before any input', async () => {
  const p = layoutDiagramPlan(plan([],nodes.slice(0,1)),canvas)
  await assert.rejects(adapter().applyDiagramPlan!({...p,canvas:{...canvas,width:1500}},new AbortController().signal), /bounds changed/)
})

test('a late debugger-banner resize and recovery preserve approved geometry during application', async () => {
  for (const initialHeight of [canvas.height, canvas.height - 32]) {
    const p = layoutDiagramPlan(plan([], nodes.slice(0, 1)), canvas)
    let currentCanvas = { ...canvas, height: initialHeight }
    let fingerprints = 0
    let styles = 0
    const driver = {
      key: async () => {}, drag: async () => {}, polyline: async () => {},
      click: async () => {}, typeText: async () => {}, checkLabelEditor: async () => {},
      configureStyle: async () => {
        // Chrome may finish animating its debugger banner after the initial
        // observation has settled, then restore the height when it is dismissed.
        currentCanvas = ++styles === 1 ? { ...canvas, height: canvas.height - 56 } : canvas
      },
      screenshotFingerprint: async () => String(++fingerprints)
    }
    const a = createExcalidrawAdapter({
      driver,
      observe: async () => ({ editorId: 'excalidraw', canvas: currentCanvas, zoom: 1, contextToken: 'test' }),
      setStage: () => {}
    } as unknown as AdapterDependencies)
    const receipt = await a.applyDiagramPlan!(p, new AbortController().signal)
    assert.equal(receipt.verified, 'partial')
    assert.deepEqual(p.canvas, canvas)
  }
})

test('long flow folds into the reported 1435 by 933 viewport', () => {
  const ns = Array.from({length:10},(_,i)=>({id:`n${i}`,label:`Process step ${i}`}))
  const p = plan(ns.slice(1).map((n,i)=>({from:ns[i]!.id,to:n.id})),ns)
  const result = layoutDiagramPlan(p,{x:0,y:0,width:1435,height:933})
  assert.ok(new Set(result.nodes.map(n=>n.rect.y)).size > 1)
  assert.deepEqual(result,layoutDiagramPlan(p,{x:0,y:0,width:1435,height:933}))
  for (const node of result.nodes) assert.ok(node.rect.x>=60 && node.rect.y>=90 && node.rect.x+node.rect.width<=1375 && node.rect.y+node.rect.height<=843)
})
test('word wrapping retains all words without shrinking text', () => {
  const p = plan([],[{id:'a',label:'Receive notification and validate delivery preferences'}])
  const result = layoutDiagramPlan(p,canvas)
  assert.equal(result.nodes[0]!.label.replace(/\n/g,' '),p.nodes[0]!.label)
  assert.ok(result.nodes[0]!.rect.width <= 326)
})

test('label selection uses the rectangle border, never its transparent interior',async()=>{
  const clicks: Array<{x:number;y:number}> = []
  const p = layoutDiagramPlan(plan([],nodes.slice(0,1)),canvas)
  const driver = {key:async()=>{},drag:async()=>{},polyline:async()=>{},click:async(point:{x:number;y:number})=>{clicks.push(point)},typeText:async()=>{},configureStyle:async()=>{},checkLabelEditor:async()=>{},screenshotFingerprint:async()=>String(++count)}
  let count = 0
  const a = createExcalidrawAdapter({driver,observe:async()=>({editorId:'excalidraw',canvas,zoom:1,contextToken:'test'}),setStage:()=>{}} as unknown as AdapterDependencies)
  await a.applyDiagramPlan!(p,new AbortController().signal)
  assert.deepEqual(clicks[0],{x:p.nodes[0]!.rect.x+p.nodes[0]!.rect.width,y:p.nodes[0]!.rect.y+p.nodes[0]!.rect.height/2})
})

test('crossing-heavy bipartite graph routes without the old crossing-free rejection',()=>{
  const edges = ['a','b','c'].flatMap(from=>['d','e','f'].map(to=>({from,to})))
  const result=layoutDiagramPlan(plan(edges),{x:0,y:0,width:1435,height:933})
  assert.equal(result.routes.length,9)
  assert.ok(result.nodes.every(n=>n.rect.x>=240))
  for(const [i,r] of result.routes.entries()) {
    for(const point of r.points) assert.ok(point.x>=20&&point.x<=1415&&point.y>=60&&point.y<=903)
    for(let j=1;j<r.points.length;j++){
      const a=r.points[j-1]!,b=r.points[j]!
      assert.ok(a.x===b.x||a.y===b.y)
      for(const n of result.nodes){
        if((n.id===edges[i]!.from&&j===1)||(n.id===edges[i]!.to&&j===r.points.length-1))continue
        assert.equal(segmentHitsRect(a,b,n.rect),false)
      }
    }
  }
})
