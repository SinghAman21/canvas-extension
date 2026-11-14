import { test, expect, type Page } from '@playwright/test'
import { build } from 'esbuild'

let bundle: string
const graph = {
  nodes:[{id:'queue',label:'Queue'},{id:'prefs',label:'Notification delivery preferences'},{id:'workers',label:'Workers\n東京 café'}],
  edges:[{from:'queue',to:'prefs'},{from:'prefs',to:'workers'}]
}
async function clipboard(page: Page) {
  await page.keyboard.press('Escape');await page.keyboard.press('Control+a');await page.keyboard.press('Control+c')
  return page.evaluate(async()=>JSON.parse(await navigator.clipboard.readText()))
}
test.beforeAll(async()=>{
  const result=await build({entryPoints:['e2e/harness.ts'],bundle:true,write:false,format:'iife',globalName:'CanvasmithTest',platform:'browser'})
  bundle=result.outputFiles[0]!.text
})
for(const startZoom of [14,50,100]) test(`readable individual sizing at ${startZoom}% with inherited styles`,async({page})=>{
  await page.goto('https://excalidraw.com/',{waitUntil:'domcontentloaded'})
  await page.locator('.excalidraw__canvas.interactive').waitFor()
  // Seed an existing element and deliberately change defaults before the run.
  await page.getByTestId('toolbar-rectangle').click()
  await page.getByTestId('strokeWidth-bold').check({force:true})
  await page.getByTestId('opacity').focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight')
  await page.mouse.move(1100,150);await page.mouse.down();await page.mouse.move(1250,210,{steps:4});await page.mouse.up()
  const before=await clipboard(page)
  await page.keyboard.press('Escape');await page.getByTestId('toolbar-text').click()
  await page.getByTestId('font-family-code').click();await page.getByTestId('fontSize-small').check({force:true})
  await page.keyboard.press('Escape');await page.keyboard.press('a')
  await page.getByTestId('round-arrow').check({force:true})
  await page.locator('[aria-label="arrowhead_end"]').click()
  await page.locator('[role="dialog"][aria-label="arrowhead_end"] button[aria-label="None"]').click()
  await page.keyboard.press('Escape');await page.keyboard.press('Escape')
  // The ordinary zoom-menu +/- controls expose exact editable zoom state.
  // Wheel events are trusted browser input, not an editor-state injection.
  await page.mouse.move(700,700)
  const cdp=await page.context().newCDPSession(page)
  for (let current=100;current>startZoom;) {
    const step=Math.min(10,current-startZoom)
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:700,y:700,deltaX:0,deltaY:step,modifiers:2})
    await page.waitForTimeout(80)
    current-=step
  }
  await page.waitForTimeout(200)
  const initialZoom=await page.getByTestId('zoom-menu-trigger').innerText()
  expect(initialZoom).toBe(`${startZoom}%`)
  await page.exposeFunction('cdpCommand',(method:string,params:object)=>cdp.send(method as never,params as never))
  await page.addScriptTag({content:bundle})
  const plan=await page.evaluate(async graph=> (window as any).CanvasmithTest.prepare(graph),graph)
  expect(await page.getByTestId('zoom-menu-trigger').innerText()).toBe('100%')
  expect(plan.nodes.find((n:any)=>n.id==='prefs').label).toBe(graph.nodes[1]!.label)
  expect(plan.nodes.find((n:any)=>n.id==='prefs').displayLabel).toContain('\n')
  expect(plan.nodes.find((n:any)=>n.id==='queue').rect.width).toBeLessThan(plan.nodes.find((n:any)=>n.id==='prefs').rect.width)
  expect(plan.nodes.find((n:any)=>n.id==='workers').rect.height).toBeGreaterThan(plan.nodes.find((n:any)=>n.id==='queue').rect.height)
  // Normalizing the view and measuring text must leave the document unchanged.
  expect((await clipboard(page)).elements).toEqual(before.elements)
  // Leave the existing element selected: Apply must deselect before changing defaults.
  const receipt=await page.evaluate(async plan=>(window as any).CanvasmithTest.run(plan),plan)
  expect(receipt.verified).toBe('partial')
  const after=await clipboard(page)
  const original=before.elements[0]
  expect(after.elements.find((e:any)=>e.id===original.id)).toEqual(original)
  const fresh=after.elements.filter((e:any)=>e.id!==original.id)
  const texts=fresh.filter((e:any)=>e.type==='text')
  expect(texts).toHaveLength(3)
  for(const node of plan.nodes){
    const text=texts.find((e:any)=>e.originalText===node.displayLabel)
    expect(text,`missing label ${node.label}`).toBeTruthy()
    expect(text.fontSize).toBe(20);expect(text.fontFamily).toBe(5)
    const shape=fresh.find((e:any)=>e.id===text.containerId)
    expect(shape.roundness).toBeTruthy();expect(shape.strokeWidth).toBe(2);expect(shape.roughness).toBe(1)
    expect(text.width).toBeLessThanOrEqual(shape.width-20)
    expect(text.height).toBeLessThanOrEqual(shape.height-14)
    expect(shape.width).toBeCloseTo(node.rect.width,0)
  }
  const arrows=fresh.filter((e:any)=>e.type==='arrow')
  expect(arrows).toHaveLength(2)
  for(const a of arrows){expect(a.startArrowhead).toBeNull();expect(a.endArrowhead).toBe('arrow');expect(a.roundness).toBeNull();expect(a.strokeWidth).toBe(2);expect(a.opacity).toBe(100)}
  await page.keyboard.press('Escape')
  await page.screenshot({path:test.info().outputPath('readable.png')})
  await test.info().attach('starting-zoom',{body:initialZoom,contentType:'text/plain'})
})


test('changed or unreadable zoom blocks application before drawing',async({page})=>{
  await page.goto('https://excalidraw.com/',{waitUntil:'domcontentloaded'})
  await page.locator('.excalidraw__canvas.interactive').waitFor()
  const cdp=await page.context().newCDPSession(page)
  await page.exposeFunction('cdpCommand',(method:string,params:object)=>cdp.send(method as never,params as never))
  await page.addScriptTag({content:bundle})
  const plan=await page.evaluate(async graph=>(window as any).CanvasmithTest.prepare(graph),graph)
  await page.mouse.move(700,700)
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:700,y:700,deltaX:0,deltaY:10,modifiers:2})
  await expect(page.getByTestId('zoom-menu-trigger')).toHaveText('90%')
  await expect(page.evaluate(async plan=>(window as any).CanvasmithTest.run(plan),plan)).rejects.toThrow(/zoom or document changed/)
  expect((await clipboard(page)).elements).toHaveLength(0)
  // Simulate a missing public zoom control to exercise explicit unknown handling.
  await page.getByTestId('zoom-menu-trigger').evaluate(e=>e.remove())
  await expect(page.evaluate(async graph=>(window as any).CanvasmithTest.prepare(graph),graph)).rejects.toThrow(/zoom controls/)
})

test('unavailable required style fails before any shapes are drawn',async({page})=>{
  await page.goto('https://excalidraw.com/',{waitUntil:'domcontentloaded'})
  await page.locator('.excalidraw__canvas.interactive').waitFor()
  const cdp=await page.context().newCDPSession(page)
  await page.exposeFunction('cdpCommand',(method:string,params:object)=>cdp.send(method as never,params as never))
  await page.addScriptTag({content:bundle})
  const plan=await page.evaluate(async graph=>(window as any).CanvasmithTest.prepare(graph),graph)
  await page.getByTestId('toolbar-text').click()
  await page.addStyleTag({content:'[data-testid="font-family-hand-drawn"] { display:none !important; }'})
  await expect(page.evaluate(async plan=>(window as any).CanvasmithTest.run(plan),plan)).rejects.toThrow(/control unavailable or not confirmed/)
  expect((await clipboard(page)).elements).toHaveLength(0)
})

test.describe('native side-panel sized viewport',()=>{
 test.use({viewport:{width:1033,height:888}})
 test('compact Excalidraw controls establish the preset and render readable nodes',async({page})=>{
  await page.goto('https://excalidraw.com/',{waitUntil:'domcontentloaded'})
  await page.locator('.excalidraw__canvas.interactive').waitFor()
  const cdp=await page.context().newCDPSession(page)
  await page.exposeFunction('cdpCommand',(method:string,params:object)=>cdp.send(method as never,params as never))
  await page.addScriptTag({content:bundle})
  const plan=await page.evaluate(async graph=>(window as any).CanvasmithTest.prepare(graph),graph)
  await page.evaluate(async plan=>(window as any).CanvasmithTest.run(plan),plan)
  const scene=await clipboard(page)
  expect(scene.elements.filter((e:any)=>e.type==='rectangle')).toHaveLength(3)
  const texts=scene.elements.filter((e:any)=>e.type==='text')
  expect(texts).toHaveLength(3)
  for(const text of texts){expect(text.fontSize).toBe(20);expect(text.fontFamily).toBe(5)}
  for(const arrow of scene.elements.filter((e:any)=>e.type==='arrow')){
   expect(arrow.strokeWidth).toBe(2);expect(arrow.startArrowhead).toBeNull();expect(arrow.endArrowhead).toBe('arrow');expect(arrow.startBinding).toBeTruthy();expect(arrow.endBinding).toBeTruthy()
  }
  await page.keyboard.press('Escape');await page.screenshot({path:test.info().outputPath('compact-readable.png')})
 })
})
