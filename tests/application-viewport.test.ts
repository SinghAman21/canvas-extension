import assert from 'node:assert/strict'
import {test} from 'node:test'
import {approvedGeometryFits} from '../lib/application-viewport'
import type {PositionedDiagramPlan} from '../lib/diagram-plan'
import type {ObservedContext} from '../lib/contracts'
const plan={canvas:{x:0,y:0,width:1033,height:944},nodes:[{rect:{x:300,y:200,width:200,height:60}}],routes:[{points:[{x:500,y:230},{x:600,y:230}]}]} as PositionedDiagramPlan
const context=(canvas=plan.canvas)=>({canvas}) as ObservedContext
test('debugger banner may consume height when approved geometry stays visible',()=>{
 assert.equal(approvedGeometryFits(plan,context({...plan.canvas,height:888})),true)
 assert.deepEqual(plan.nodes[0]!.rect,{x:300,y:200,width:200,height:60})
})
test('width changes or large resizes still invalidate approval',()=>{
 assert.equal(approvedGeometryFits(plan,context({...plan.canvas,width:900})),false)
 assert.equal(approvedGeometryFits(plan,context({...plan.canvas,height:700})),false)
})
test('banner allowance never permits clipped nodes or connector vertices',()=>{
 const lower={...plan,nodes:[{rect:{x:300,y:850,width:200,height:60}}]} as PositionedDiagramPlan
 assert.equal(approvedGeometryFits(lower,context({...plan.canvas,height:888})),false)
 const routed={...plan,routes:[{points:[{x:500,y:230},{x:500,y:900}]}]} as PositionedDiagramPlan
 assert.equal(approvedGeometryFits(routed,context({...plan.canvas,height:888})),false)
})
