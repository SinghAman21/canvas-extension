import { test, expect, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'
let bundle: string
const rich = {
  schemaVersion: 2,
  title: 'Notification delivery',
  nodes: [
    { id: 'api', label: 'API Gateway' },
    { id: 'queue', label: 'Message Queue', importance: 'primary' },
    { id: 'workers', label: 'Workers' },
    { id: 'out', label: 'Delivery' },
    { id: 'store', label: 'Datastore', role: 'store', importance: 'supporting' },
    { id: 'note', label: 'Retries are bounded', role: 'annotation' }
  ],
  edges: [
    { from: 'api', to: 'queue', kind: 'primary' },
    { from: 'queue', to: 'workers', kind: 'primary' },
    { from: 'workers', to: 'out', kind: 'primary' },
    { from: 'api', to: 'store', kind: 'secondary' },
    { from: 'workers', to: 'store', kind: 'secondary' },
    { from: 'workers', to: 'queue', kind: 'feedback' }
  ]
}
async function setup(page: Page) {
  await page.goto('https://excalidraw.com/', { waitUntil: 'domcontentloaded' })
  await page.locator('.excalidraw__canvas.interactive').waitFor()
  const cdp = await page.context().newCDPSession(page)
  await page.exposeFunction('cdpCommand', (method: string, params: object) =>
    cdp.send(method as never, params as never)
  )
  await page.addScriptTag({ content: bundle })
}
async function draw(page: Page, graph: object) {
  const plan = await page.evaluate(async (graph) => (window as any).CanvasmithTest.prepare(graph), graph)
  await page.evaluate(async (plan) => (window as any).CanvasmithTest.run(plan), plan)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  const scene = await page.evaluate(async () => JSON.parse(await navigator.clipboard.readText()))
  await writeFile(test.info().outputPath('native-scene.json'), JSON.stringify({ plan, scene }, null, 2))
  await test
    .info()
    .attach('native-scene', {
      body: JSON.stringify({ plan, scene }, null, 2),
      contentType: 'application/json'
    })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.screenshot({ path: test.info().outputPath('diagram.png') })
  return { plan, scene }
}
test.beforeAll(async () => {
  bundle = (
    await build({
      entryPoints: ['e2e/harness.ts'],
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'CanvasmithTest',
      platform: 'browser'
    })
  ).outputFiles[0]!.text
})
for (const width of [1435, 1033])
  test.describe(`semantic hierarchy at ${width}px`, () => {
    test.use({ viewport: { width, height: 1000 } })
    test('primary flow, hero, supporting dependency, feedback, title and free note', async ({ page }) => {
      await setup(page)
      const { plan, scene } = await draw(page, rich)
      const texts = scene.elements.filter((e: any) => e.type === 'text')
      expect(texts).toHaveLength(7)
      const byText = (label: string) => texts.find((e: any) => e.originalText.replace(/\s+/g, ' ') === label)
      const title = byText(rich.title)
      expect(title.fontSize).toBe(28)
      expect(title.containerId).toBeNull()
      const note = byText('Retries are bounded')
      expect(note.fontSize).toBe(20)
      expect(note.containerId).toBeNull()
      expect(note.strokeColor).toBe('#343a40')
      const queue = scene.elements.find((e: any) => e.id === byText('Message Queue').containerId)
      expect(queue.backgroundColor).toBe('#a5d8ff')
      expect(queue.strokeColor).toBe('#1e1e1e')
      expect(queue.strokeWidth).toBe(4)
      expect(queue.roughness).toBe(1)
      expect(queue.roundness).toBeTruthy()
      expect(byText('Message Queue').strokeColor).toBe('#1e1e1e')
      const store = scene.elements.find((e: any) => e.id === byText('Datastore').containerId)
      expect(store.strokeStyle).toBe('dashed')
      expect(store.strokeWidth).toBe(1)
      expect(store.roughness).toBe(0)
      expect(store.backgroundColor).toBe('transparent')
      const arrows = scene.elements.filter((e: any) => e.type === 'arrow')
      expect(arrows).toHaveLength(6)
      for (const [i, edge] of rich.edges.entries()) {
        const from = byText(rich.nodes.find((n) => n.id === edge.from)!.label).containerId,
          to = byText(rich.nodes.find((n) => n.id === edge.to)!.label).containerId
        const arrow = arrows.find(
          (a: any) => a.startBinding?.elementId === from && a.endBinding?.elementId === to
        )
        expect(arrow, `${edge.from} → ${edge.to}`).toBeTruthy()
        expect(arrow.strokeStyle).toBe(
          edge.kind === 'primary' ? 'solid' : edge.kind === 'feedback' ? 'dotted' : 'dashed'
        )
        expect(arrow.strokeWidth).toBe(edge.kind === 'primary' ? 2 : 1)
        expect(plan.edgeStyles[i]).toBe(edge.kind)
      }
      for (const node of plan.nodes) expect(byText(node.label).width).toBeLessThanOrEqual(node.rect.width + 5)
    })
  })
test.describe('section hierarchy', () => {
  test.use({ viewport: { width: 1800, height: 1200 } })
  test('section outlines and headings are distinct from component containers', async ({ page }) => {
    await setup(page)
    const graph = {
      schemaVersion: 2,
      title: 'Delivery pipeline',
      sections: [
        { id: 'in', title: 'Ingress' },
        { id: 'out', title: 'Processing' }
      ],
      nodes: [
        { id: 'a', label: 'API', sectionId: 'in' },
        { id: 'b', label: 'Validate', sectionId: 'in' },
        { id: 'c', label: 'Queue', sectionId: 'out', importance: 'primary' },
        { id: 'd', label: 'Send', sectionId: 'out' }
      ],
      edges: [
        { from: 'a', to: 'b', kind: 'primary' },
        { from: 'b', to: 'c', kind: 'primary' },
        { from: 'c', to: 'd', kind: 'primary' }
      ]
    }
    const { scene } = await draw(page, graph)
    const regions = scene.elements.filter((e: any) => e.type === 'line' && e.strokeStyle === 'dashed')
    expect(regions).toHaveLength(2)
    for (const r of regions) {
      expect(r.strokeWidth).toBe(1)
      expect(r.roughness).toBe(0)
      expect(r.backgroundColor).toBe('transparent')
      expect(r.roundness).toBeNull()
    }
    for (const title of ['Ingress', 'Processing']) {
      const heading = scene.elements.find((e: any) => e.type === 'text' && e.text === title)
      expect(heading.containerId).toBeNull()
      expect(heading.fontSize).toBe(20)
      expect(heading.strokeColor).toBe('#1971c2')
    }
    const arrows = scene.elements.filter((e: any) => e.type === 'arrow')
    expect(arrows).toHaveLength(3)
    for (const edge of graph.edges) {
      const source = scene.elements.find(
          (e: any) => e.type === 'text' && e.text === graph.nodes.find((n) => n.id === edge.from)!.label
        ),
        target = scene.elements.find(
          (e: any) => e.type === 'text' && e.text === graph.nodes.find((n) => n.id === edge.to)!.label
        )
      expect(
        arrows.some(
          (a: any) =>
            a.startBinding?.elementId === source.containerId && a.endBinding?.elementId === target.containerId
        )
      ).toBe(true)
    }
  })
})
