import { test, expect } from '@playwright/test'

// Public editor contract used when a rough outline misses a selection click.
test('double-clicking an unselected transparent rectangle creates associated text', async ({ page }) => {
  await page.goto('https://excalidraw.com/', { waitUntil: 'domcontentloaded' })
  await page.locator('.excalidraw__canvas.interactive').waitFor()
  await page.keyboard.press('r')
  await page.mouse.move(500, 300)
  await page.mouse.down()
  await page.mouse.move(740, 420)
  await page.mouse.up()
  await page.keyboard.press('Escape')
  await page.mouse.click(900, 600)
  await page.mouse.dblclick(620, 360)
  const editor = page.locator('textarea.excalidraw-wysiwyg')
  await expect(editor).toBeFocused()
  await page.keyboard.insertText('Validate credentials')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  await expect.poll(async () => {
    try {
      const scene = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
      const text = scene.elements.find((e: any) => e.type === 'text' && e.originalText === 'Validate credentials')
      return Boolean(text?.containerId && scene.elements.some((e: any) => e.type === 'rectangle' && e.id === text.containerId))
    } catch { return false }
  }).toBe(true)
  await page.screenshot({ path: test.info().outputPath('associated-label.png') })
})
