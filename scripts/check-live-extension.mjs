/** Opt-in, headed live check. Uses the built extension and real provider API. */
import { chromium } from 'playwright'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import net from 'node:net'

const server=net.createServer()
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const port=server.address().port
await new Promise(resolve=>server.close(resolve))
const profile = await mkdtemp(path.join(tmpdir(), 'canvasmith-live-'))
const output = path.resolve('test-results/live-extension')
await mkdir(output, { recursive: true })
const extension = path.resolve('.output/chrome-mv3')
const prompt = process.env.CANVASMITH_PROMPT ?? 'Create a distributed notification architecture for delivering 1 million notifications. Show a clear primary flow from API Gateway to Notification Service, Message Queue, Worker Pool and Delivery Providers, plus a Datastore for notification state. Include only essential directed relationships.'
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium', headless: false, viewport: null,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--window-size=1440,1000', `--remote-debugging-port=${port}`],
  permissions: ['clipboard-read', 'clipboard-write']
})
context.on('response',async response=>{
  if(!response.url().startsWith('https://api.groq.com/'))return
  try{const data=await response.json();const text=data.choices?.[0]?.message?.content;if(text)await writeFile(path.join(output,'provider-plan.txt'),text)}catch{}
})
let editor, panel
try {
  const worker = context.serviceWorkers().find(w => w.url().startsWith('chrome-extension://')) ?? await context.waitForEvent('serviceworker')
  const id = new URL(worker.url()).host
  const manager = await context.newPage()
  await manager.goto('chrome://extensions/')
  const developerMode = manager.getByRole('switch', { name: 'Developer mode', exact: true })
  if (await developerMode.getAttribute('aria-checked') !== 'true') await developerMode.click()
  await manager.locator('extensions-item').filter({ hasText: 'Canvasmith' }).getByRole('button', { name: 'Reload', exact: true }).click()
  await manager.waitForTimeout(500)
  editor = await context.newPage()
  await editor.goto('https://excalidraw.com/', { waitUntil: 'domcontentloaded' })
  await editor.locator('.excalidraw__canvas.interactive').waitFor()
  // Open Chrome's native panel using its public API, then use panel UI controls.
  const setup = await context.newPage()
  await setup.goto(`chrome-extension://${id}/sidepanel.html`)
  const tabId = await setup.evaluate(async () => (await chrome.tabs.query({ url: 'https://excalidraw.com/*' }))[0].id)
  await setup.evaluate(tabId => chrome.sidePanel.open({ tabId }), tabId)
  await setup.close()
  await editor.bringToFront()
  // Chromium exposes native side panels as independently created targets. A CDP
  // connection adopts them even when the original persistent context omits them.
  const inspector = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  for (let attempt = 0; attempt < 30; attempt++) {
    panel = inspector.contexts()[0].pages().find(p => p.url() === `chrome-extension://${id}/sidepanel.html`)
    if (panel) break
    await editor.waitForTimeout(100)
  }
  assert.ok(panel, 'Native side panel was not created')
  await editor.waitForTimeout(500)
  await panel.getByRole('button', { name: 'Connect current tab', exact: true }).click()
  await panel.getByRole('button', { name: 'Disconnect', exact: true }).waitFor()
  await panel.getByRole('textbox', { name: 'Describe a diagram' }).fill(prompt)
  await panel.getByRole('button', { name: 'Create plan', exact: true }).click()
  console.log('Submitted the prompt to the configured provider.')
  await Promise.race([panel.getByRole('button', { name: 'Apply', exact: true }).waitFor({ timeout: 70_000 }),panel.locator('.error-banner').waitFor({timeout:70_000}).then(async()=>{throw new Error(await panel.locator('.error-banner').innerText())})])
  const response = await panel.evaluate(() => chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), target: 'background', kind: 'GET_STATE' }))
  assert.ok(response.ok && response.value.pendingPlan, 'A reviewable graph was not returned')
  const plan = response.value.pendingPlan
  await panel.screenshot({ path: path.join(output, 'review.png') })
  console.log(`Applying ${plan.nodeCount} nodes and ${plan.edgeCount} connectors through the native panel.`)
  // Optional real-window regression: resize after the adapter's settling period,
  // while its first text tool is being prepared, then restore during drawing.
  // This exercises Chrome viewport changes without mocking editor observations.
  const viewportChanges = []
  const resizing = process.env.CANVASMITH_RESIZE_DURING_APPLY === '1' ? (async () => {
    await editor.locator('[data-testid="toolbar-text"][aria-pressed="true"]').waitFor({ timeout: 15_000 })
    const cdp = await context.newCDPSession(editor)
    try {
      const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget')
      // Recover part of Chrome's banner height, then return to its smaller
      // viewport. Both sizes retain the space reserved by the approved layout.
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { height: bounds.height + 24 } })
      await editor.waitForTimeout(300)
      viewportChanges.push(await editor.evaluate(() => ({ width: innerWidth, height: innerHeight })))
      await editor.waitForTimeout(900)
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { height: bounds.height } })
      await editor.waitForTimeout(300)
      viewportChanges.push(await editor.evaluate(() => ({ width: innerWidth, height: innerHeight })))
      assert.equal(viewportChanges[0].height - viewportChanges[1].height, 24, 'The live viewport resize did not occur')
      console.log('Exercised a late 24px viewport recovery and shrink during Apply.')
    } finally { await cdp.detach() }
  })() : undefined
  await panel.getByRole('button', { name: 'Apply', exact: true }).click()
  if (resizing) await resizing
  await panel.locator('.progress-card h2').filter({ hasText: /^(partial|error|Cancelled)/ }).waitFor({ timeout: 90_000 })
  const result = await panel.locator('.progress-card').innerText()
  assert.ok(result.startsWith('partial'), result)
  // Focus the editor in a reserved empty margin before copying native elements.
  await editor.bringToFront()
  await editor.keyboard.press('Escape'); await editor.keyboard.press('v')
  await editor.mouse.click(220, (await editor.evaluate(() => innerHeight)) - 100)
  await editor.keyboard.press('Control+a'); await editor.keyboard.press('Control+c')
  let scene
  const clipboardDiagnostics = []
  for (let attempt = 0; attempt < 30; attempt++) {
    if (attempt > 0 && attempt % 10 === 0) await editor.keyboard.press('Control+c')
    const text = await editor.evaluate(() => navigator.clipboard.readText())
    try {
      const parsed = JSON.parse(text)
      if (parsed.type === 'excalidraw/clipboard') { scene = parsed; break }
      clipboardDiagnostics.push({ attempt, type: parsed.type, elements: Array.isArray(parsed.elements) ? parsed.elements.length : undefined })
    } catch { clipboardDiagnostics.push({ attempt, json: false, length: text.length }) }
    await editor.waitForTimeout(100)
  }
  if (!scene) await writeFile(path.join(output, 'clipboard-diagnostics.json'), JSON.stringify(clipboardDiagnostics, null, 2))
  assert.ok(scene, 'The editor did not return native clipboard elements')
  await writeFile(path.join(output,'scene.json'),JSON.stringify(scene,null,2))
  const normalize = text => text.replace(/\s+/gu, ' ').trim()
  const texts = scene.elements.filter(e => e.type === 'text')
  const arrows = scene.elements.filter(e => e.type === 'arrow')
  const sectionTitles=(plan.sections??[]).filter(s=>plan.nodes.some(n=>n.sectionId===s.id))
  assert.equal(texts.length, plan.nodeCount+(plan.title?1:0)+sectionTitles.length)
  if(plan.title){const title=texts.find(e=>!e.containerId&&normalize(e.originalText)===normalize(plan.title));assert.ok(title,'Missing diagram title');assert.equal(title.fontSize,28)}
  for(const section of sectionTitles)assert.ok(texts.some(e=>!e.containerId&&normalize(e.originalText)===normalize(section.title)),'Missing section heading')
  assert.equal(arrows.length, plan.edgeCount)
  const ids = new Map()
  for (const node of plan.nodes) {
    const text = texts.find(e => normalize(e.originalText) === normalize(node.label) && (node.role==='annotation'?!e.containerId:Boolean(e.containerId)))
    assert.ok(text, `Missing committed label: ${node.label}`)
    assert.equal(text.fontSize, 20)
    assert.equal(text.fontFamily, 5)
    if(node.role==='annotation')assert.ok(!text.containerId,'Annotation was unexpectedly bound to a container')
    else {assert.ok(text.containerId, `Label has no container: ${node.label}`);ids.set(node.id, text.containerId)}
  }
  for (const edge of plan.edges) assert.ok(arrows.some(a => a.startBinding?.elementId === ids.get(edge.from) && a.endBinding?.elementId === ids.get(edge.to)), `Wrong or missing binding: ${edge.from} → ${edge.to}`)
  await editor.keyboard.press('Escape'); await editor.keyboard.press('Escape')
  await editor.waitForTimeout(1300)
  await editor.screenshot({ path: path.join(output, 'diagram.png') })
  await panel.screenshot({ path: path.join(output, 'result.png') })
  await writeFile(path.join(output, 'scene.json'), JSON.stringify(scene, null, 2))
  await writeFile(path.join(output, 'result.json'), JSON.stringify({ title: plan.title, nodes: plan.nodeCount, textElements: texts.length, edges: arrows.length, browser: context.browser()?.version(), viewport: await editor.evaluate(() => ({ width: innerWidth, height: innerHeight })), viewportChanges, runtimeVerification: 'partial', testReadback: 'exact node text and endpoint identities passed' }, null, 2))
  console.log(`Live extension check passed: ${plan.nodeCount} node labels and ${arrows.length} bound arrows. Artifacts: ${output}`)
} catch (error) {
  if (editor && !editor.isClosed()) await editor.screenshot({ path: path.join(output, 'failure-editor.png') }).catch(() => {})
  if (panel && !panel.isClosed()) await panel.screenshot({ path: path.join(output, 'failure-panel.png') }).catch(() => {})
  throw error
} finally {
  await context.close()
  await rm(profile, { recursive: true, force: true })
}
