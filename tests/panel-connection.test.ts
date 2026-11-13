import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maintainPanelConnection } from '../lib/panel-connection'

test('heartbeats, transport recovery, and intentional cleanup preserve lifecycle', async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']})
  const original = Object.getOwnPropertyDescriptor(globalThis,'chrome')
  Object.defineProperty(globalThis,'chrome',{configurable:true,value:{runtime:{lastError:undefined}}})
  t.after(()=>{if(original) Object.defineProperty(globalThis,'chrome',original);else Reflect.deleteProperty(globalThis,'chrome')})
  const ports: Array<{ disconnect():void; fire():void; messages:number }> = []
  let syncs=0, errors=0
  const close = maintainPanelConnection({
    open:()=>{
      let listener=()=>{}
      const port = {onDisconnect:{addListener:(fn:()=>void)=>{listener=fn}},postMessage:()=>{port.messages++},messages:0,disconnect:()=>listener(),fire:()=>listener()}
      ports.push(port)
      return port as unknown as chrome.runtime.Port
    },
    sync:async()=>{syncs++},onError:()=>{errors++}
  })
  assert.equal(ports.length,1)
  t.mock.timers.tick(20_000)
  assert.equal(ports[0]!.messages,1)
  ports[0]!.fire()
  t.mock.timers.tick(500)
  assert.equal(ports.length,2)
  assert.equal(syncs,2)
  assert.equal(errors,0)
  close()
  t.mock.timers.tick(60_000)
  assert.equal(ports.length,2)
  assert.equal(ports[1]!.messages,0)
})
