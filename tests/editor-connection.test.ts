import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEditorObserver, type EditorTransport } from '../lib/editor-connection'
import type { ObservedContext } from '../lib/contracts'
const context = {editorId:'excalidraw',url:'https://excalidraw.com/'} as ObservedContext
function fixture() {
  let available = true, injections = 0, requests = 0
  const transport: EditorTransport = {
    request: async () => { requests++; if (!available) throw new Error('Receiving end does not exist.'); return {ok:true,value:context} },
    tabUrl: async () => context.url,
    inject: async () => { injections++; available = true }
  }
  return {transport,observe:createEditorObserver(transport),missing:()=>{available=false},counts:()=>({injections,requests})}
}
test('healthy observation does not reinject',async()=>{
  const f=fixture(); assert.equal(await f.observe(1),context); assert.deepEqual(f.counts(),{injections:0,requests:1})
})
test('missing receiver is restored and observation retried',async()=>{
  const f=fixture();f.missing();assert.equal(await f.observe(1),context);assert.deepEqual(f.counts(),{injections:1,requests:2})
})
test('simultaneous observers share recovery',async()=>{
  const f=fixture();f.missing(); await Promise.all([f.observe(1),f.observe(1)]);assert.equal(f.counts().injections,1)
})
test('canvas-not-ready errors preserve the reason without injection',async()=>{
  const f=fixture();f.transport.request=async()=>({ok:false,error:'Canvas still loading'})
  await assert.rejects(f.observe(1),/Canvas still loading/);assert.equal(f.counts().injections,0)
})
test('navigation to unsupported or insecure sites prevents injection',async()=>{
  for(const url of ['https://example.com/','http://excalidraw.com/']){
    const f=fixture();f.missing();f.transport.tabUrl=async()=>url
    await assert.rejects(f.observe(1),/supported HTTPS editor/);assert.equal(f.counts().injections,0)
  }
})
test('permission errors are actionable and recovery can be retried',async()=>{
  const f=fixture();f.missing();f.transport.inject=async()=>{throw new Error('Cannot access contents of url')}
  await assert.rejects(f.observe(1),/Cannot access.*site access/)
  f.transport.inject=async()=>{};f.transport.request=async()=>({ok:true,value:context})
  assert.equal(await f.observe(1),context)
})
test('persistent absent response is not treated as a connection',async()=>{
  const f=fixture();f.transport.request=async()=>undefined
  await assert.rejects(f.observe(1),/did not respond/)
})
