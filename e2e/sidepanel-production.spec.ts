import { test, expect, chromium } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const extensionPath = path.resolve('.output/chrome-mv3')
const plans = [
  {
    schemaVersion: 2,
    title: 'Simple login',
    nodes: [{ id: 'start', label: 'Sign in' }, { id: 'home', label: 'Dashboard' }],
    edges: [{ from: 'start', to: 'home' }]
  },
  {
    schemaVersion: 2,
    title: 'Login with recovery',
    nodes: [{ id: 'start', label: 'Sign in' }, { id: 'recover', label: 'Recover account' }, { id: 'home', label: 'Dashboard' }],
    edges: [{ from: 'start', to: 'recover' }, { from: 'recover', to: 'home' }]
  }
]

test('side panel handles setup, conversation, choice, session, execution and cursor', async ({}, testInfo) => {
  test.setTimeout(240_000)
  const profile = await mkdtemp('/tmp/canvasmith-production-qa-')
  const browser = await chromium.launchPersistentContext(profile, {
    headless: false,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    viewport: { width: 1435, height: 933 }
  })
  const providerInputs: string[] = []
  try {
    await browser.route('https://api.groq.com/**', async route => {
      const body = route.request().postDataJSON() as { messages: Array<{ content: string }> }
      providerInputs.push(body.messages[1]?.content ?? '')
      if (providerInputs.length === 3) {
        await route.fulfill({ status: 401, contentType: 'text/plain', body: 'Invalid test key' })
        return
      }
      const plan = plans[providerInputs.length - 1]
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) } }] })
      })
    })

    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker')
    const extensionId = new URL(worker.url()).host
    const editor = await browser.newPage()
    await editor.goto('https://excalidraw.com/', { waitUntil: 'domcontentloaded' })
    await editor.locator('.excalidraw__canvas.interactive').waitFor()
    await editor.screenshot({ path: testInfo.outputPath('editor-before.png') })

    const panel = await browser.newPage()
    await panel.setViewportSize({ width: 390, height: 780 })
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`)
    await expect(panel.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await panel.getByRole('textbox', { name: 'Message Canvasmith' }).fill('Create a login flow')
    await expect(panel.getByRole('button', { name: 'Send message' })).toBeEnabled()
    await panel.screenshot({ path: testInfo.outputPath('prompt-ready.png') })
    await panel.getByRole('button', { name: 'Send message' }).click()
    await expect(panel.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(panel.getByRole('radio', { name: 'Groq' })).toBeChecked()
    await expect(panel.getByRole('checkbox')).not.toBeChecked()
    await expect(panel.locator('input[type=file]')).toHaveCount(0)

    const key = panel.getByRole('textbox', { name: 'API key' })
    await key.fill('qa-fake-key-1234')
    await expect(key).toHaveAttribute('type', 'password')
    await panel.getByRole('button', { name: 'Show API key' }).click()
    await expect(key).toHaveAttribute('type', 'text')
    await expect(key).toHaveValue('qa-fake-key-1234')
    await panel.screenshot({ path: testInfo.outputPath('settings-key-visible.png') })
    await panel.getByRole('button', { name: 'Hide API key' }).click()
    await expect(key).toHaveAttribute('type', 'password')
    await panel.screenshot({ path: testInfo.outputPath('settings-key-hidden.png') })
    await panel.setViewportSize({ width: 320, height: 720 })
    expect(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await panel.screenshot({ path: testInfo.outputPath('settings-320.png') })
    await panel.setViewportSize({ width: 390, height: 780 })
    await panel.getByRole('button', { name: 'Save settings' }).click()
    await expect(panel.getByRole('textbox', { name: 'Message Canvasmith' })).toHaveValue('Create a login flow')
    await panel.getByRole('button', { name: 'Open settings' }).click()
    await expect(panel.getByText('Saved key ending in ••••1234')).toBeVisible()
    await panel.getByRole('button', { name: 'Close settings' }).click()

    // A normal Chrome side panel leaves the editor as the active tab. In a tab-based
    // test surface, click its real Connect button while the editor tab is active.
    await editor.bringToFront()
    await panel.evaluate(() => (document.querySelector('.connect-button') as HTMLButtonElement).click())
    await expect(panel.getByText('Connected to Excalidraw')).toBeVisible()
    await panel.bringToFront()
    await panel.getByRole('button', { name: 'Send message' }).click()
    await expect(panel.getByRole('heading', { name: 'Simple login' })).toBeVisible({ timeout: 90_000 })
    await expect.poll(() => providerInputs.length).toBe(1)
    await expect(panel.locator('.flow-node').getByText('Sign in', { exact: true })).toBeVisible()
    await panel.screenshot({ path: testInfo.outputPath('first-plan.png') })

    await panel.getByRole('button', { name: 'Disconnect' }).click()
    await expect(panel.getByText('No site connected')).toBeVisible()
    await panel.getByRole('textbox', { name: 'Message Canvasmith' }).fill('Add a recovery path')
    // Send also reconnects from the disconnected state.
    await editor.bringToFront()
    await panel.evaluate(() => (document.querySelector('.send-button') as HTMLButtonElement).click())
    await expect(panel.getByRole('heading', { name: 'Login with recovery' })).toBeVisible({ timeout: 90_000 })
    await panel.bringToFront()
    expect(providerInputs).toHaveLength(2)
    expect(providerInputs[1]).toContain('Create a login flow')
    expect(providerInputs[1]).toContain('Add a recovery path')
    await panel.getByText('Read full plan').last().click()
    await expect(panel.getByText('Recover account', { exact: true }).last()).toBeVisible()
    await panel.screenshot({ path: testInfo.outputPath('two-plans.png') })
    await panel.setViewportSize({ width: 320, height: 720 })
    expect(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await panel.screenshot({ path: testInfo.outputPath('two-plans-320.png') })
    await panel.setViewportSize({ width: 390, height: 780 })

    await panel.getByRole('button', { name: 'Choose this plan' }).click()
    await expect(panel.getByRole('button', { name: 'Selected' })).toHaveCount(1)
    await panel.getByRole('button', { name: 'Save session' }).click()
    await panel.reload()
    await expect(panel.getByRole('heading', { name: 'Simple login' })).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'Login with recovery' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Selected' })).toHaveCount(1)
    await expect(panel.getByRole('button', { name: 'Saved' })).toBeVisible()
    await panel.screenshot({ path: testInfo.outputPath('selected-plan-restored.png') })

    await panel.getByRole('button', { name: 'Open settings' }).click()
    await panel.getByRole('checkbox').check()
    await panel.getByRole('button', { name: 'Save settings' }).click()
    const connectedTabId = await panel.evaluate(async () => {
      const response = await chrome.runtime.sendMessage({ protocolVersion: 1, target: 'background', kind: 'GET_STATE', requestId: crypto.randomUUID() })
      return response.value.tabId as number
    })
    await panel.evaluate(async id => {
      await chrome.scripting.executeScript({ target: { tabId: id }, func: () => {
        ;(globalThis as { __cursorEvents?: number }).__cursorEvents = 0
        chrome.runtime.onMessage.addListener(message => {
          if (message?.kind === 'CURSOR_EVENT') (globalThis as { __cursorEvents?: number }).__cursorEvents!++
        })
      } })
    }, connectedTabId)
    await panel.getByRole('button', { name: 'Execute' }).click()
    await expect.poll(async () => panel.evaluate(async id => {
      const result = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => (globalThis as { __cursorEvents?: number }).__cursorEvents ?? 0 })
      return result[0]?.result as number
    }, connectedTabId), { timeout: 30_000 }).toBeGreaterThan(0)
    await editor.screenshot({ path: testInfo.outputPath('cursor-visible-during-execution.png') })
    await expect(panel.getByText('Plan executed. Review the result in your editor.')).toBeVisible({ timeout: 150_000 })
    const executionState = await panel.evaluate(async () => {
      const response = await chrome.runtime.sendMessage({ protocolVersion: 1, target: 'background', kind: 'GET_STATE', requestId: crypto.randomUUID() })
      return { stage: response.value.stage as string, detail: response.value.detail as string }
    })
    const visibleCursorEvents = await panel.evaluate(async id => {
      const result = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => (globalThis as { __cursorEvents?: number }).__cursorEvents ?? 0 })
      return result[0]?.result as number
    }, connectedTabId)
    expect(visibleCursorEvents).toBeGreaterThan(0)
    await editor.screenshot({ path: testInfo.outputPath('editor-after-execution.png') })
    await panel.screenshot({ path: testInfo.outputPath('execution-result.png') })

    await panel.getByRole('button', { name: 'Open settings' }).click()
    await panel.getByRole('checkbox').uncheck()
    await panel.getByRole('button', { name: 'Save settings' }).click()
    await panel.evaluate(async id => {
      await chrome.scripting.executeScript({ target: { tabId: id }, func: () => { (globalThis as { __cursorEvents?: number }).__cursorEvents = 0 } })
    }, connectedTabId)
    const fixture = await panel.evaluate(async () => chrome.runtime.sendMessage({ protocolVersion: 1, target: 'background', kind: 'RUN_FIXTURE', requestId: crypto.randomUUID() }))
    expect(fixture.ok).toBe(true)
    const hiddenCursorEvents = await panel.evaluate(async id => {
      const result = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => (globalThis as { __cursorEvents?: number }).__cursorEvents ?? 0 })
      return result[0]?.result as number
    }, connectedTabId)
    expect(hiddenCursorEvents).toBe(0)
    await panel.screenshot({ path: testInfo.outputPath('cursor-off-after-fixture.png') })
    await panel.getByRole('textbox', { name: 'Message Canvasmith' }).fill('Add an audit trail')
    await panel.getByRole('button', { name: 'Send message' }).click()
    await expect(panel.getByText('Couldn’t create this plan. The AI provider rejected the request: Invalid test key')).toBeVisible()
    await panel.screenshot({ path: testInfo.outputPath('provider-error.png') })
    await writeFile(testInfo.outputPath('flow-proof.json'), JSON.stringify({
      editorUrl: 'https://excalidraw.com/',
      provider: 'Groq (mocked at network boundary)',
      providerInputs,
      providerResponses: plans,
      selectedPlan: 'Simple login',
      savedSessionRestored: true,
      executionState,
      visibleCursorEvents,
      hiddenCursorEvents,
      providerErrorShown: true,
      viewportWidthsChecked: [390, 320]
    }, null, 2))
    console.log(JSON.stringify({ providerCalls: providerInputs.length, visibleCursorEvents, hiddenCursorEvents, selectedPlan: 'Simple login', sessionRestored: true, providerErrorShown: true }))
  } finally {
    await browser.close()
    await rm(profile, { recursive: true, force: true })
  }
})
