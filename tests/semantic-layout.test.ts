import { measureLabel } from '../lib/diagram-style'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDiagramPlan, layoutDiagramPlan, summarizeDiagramPlan, segmentHitsRect } from '../lib/diagram-plan'
import { analyzeFlow, visualStyles, visualStyle } from '../lib/visual-semantics'
const canvas = { x: 0, y: 0, width: 1435, height: 1000 }
const graph = parseDiagramPlan({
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
})
test('primary flow is explicit, feedback retained, side dependencies do not become the spine', () => {
  const flow = analyzeFlow(graph)
  assert.deepEqual(flow.spine, ['api', 'queue', 'workers', 'out'])
  assert.equal(flow.nodeStyles.get('queue'), 'hero')
  assert.equal(flow.nodeStyles.get('store'), 'support')
  assert.equal(flow.nodeStyles.get('note'), 'note')
  assert.deepEqual(flow.edgeStyles, ['primary', 'primary', 'primary', 'secondary', 'secondary', 'feedback'])
})
test('composition is deterministic, keeps every relationship, and places a clear spine', () => {
  const p = layoutDiagramPlan(graph, canvas),
    again = layoutDiagramPlan(graph, canvas)
  assert.deepEqual(p, again)
  assert.equal(p.routes.length, graph.edges.length)
  const main = p.composition!.primaryFlow.map((id) => p.nodes.find((n) => n.id === id)!.rect)
  assert.ok(
    main.every((r) => Math.abs(r.x + r.width / 2 - main[0]!.x - main[0]!.width / 2) < 1) ||
      main.every((r) => Math.abs(r.y + r.height / 2 - main[0]!.y - main[0]!.height / 2) < 1)
  )
  assert.ok(p.decorations!.some((d) => d.kind === 'title'))
  assert.equal(p.nodes.find((n) => n.id === 'queue')!.visualStyle, 'hero')
})
test('section regions contain members, are disjoint, and headings have space', () => {
  const g = parseDiagramPlan({
    title: 'Pipeline',
    sections: [
      { id: 'in', title: 'Ingress' },
      { id: 'out', title: 'Delivery' }
    ],
    nodes: [
      { id: 'a', label: 'API', sectionId: 'in' },
      { id: 'b', label: 'Validate', sectionId: 'in' },
      { id: 'c', label: 'Queue', sectionId: 'out' },
      { id: 'd', label: 'Send', sectionId: 'out' }
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'd' }
    ]
  })
  const p = layoutDiagramPlan(g, { ...canvas, width: 1800, height: 1200 })
  const regions = p.decorations!.filter((d) => d.kind === 'section')
  assert.equal(regions.length, 2)
  assert.ok(regions.every((d) => d.visualStyle === 'section'))
  for (const [i, section] of g.sections!.entries())
    for (const n of p.nodes.filter((n) => n.sectionId === section.id)) {
      const r = regions[i]!.rect
      assert.ok(n.rect.x > r.x && n.rect.x + n.rect.width < r.x + r.width && n.rect.y >= r.y + 56)
    }
  assert.equal(p.decorations!.filter((d) => d.kind === 'heading').length, 2)
})
test('schema rejects unknown/duplicate sections, bad versions and annotation endpoints', () => {
  assert.throws(() => parseDiagramPlan({ ...graph, schemaVersion: 3 }))
  assert.throws(
    () =>
      parseDiagramPlan({
        ...graph,
        sections: [
          { id: 'a', title: 'One' },
          { id: 'a', title: 'Two' }
        ]
      }),
    /Duplicate section/
  )
  assert.throws(
    () => parseDiagramPlan({ ...graph, nodes: [{ id: 'a', label: 'One', sectionId: 'missing' }], edges: [] }),
    /Unknown section/
  )
  assert.throws(() => parseDiagramPlan({ ...graph, edges: [{ from: 'api', to: 'note' }] }), /Annotations/)
})
test('review preserves semantic roles without exposing coordinates', () => {
  const summary = summarizeDiagramPlan(layoutDiagramPlan(graph, canvas))
  assert.equal(summary.nodes.find((n) => n.id === 'queue')!.importance, 'primary')
  assert.equal(summary.edges.at(-1)!.kind, 'feedback')
  assert.equal('rect' in summary.nodes[0]!, false)
})
test('visual vocabulary varies multiple attributes without making everything colorful', () => {
  assert.equal(visualStyles.hero.background, 'blue')
  assert.equal(visualStyles.hero.width, 'bold')
  assert.equal(visualStyles.support.background, 'transparent')
  assert.equal(visualStyles.support.line, 'Dashed')
  assert.equal(visualStyles.support.rough, 'Architect')
  assert.equal(visualStyles.feedback.line, 'Dotted')
  assert.equal(visualStyles.section.edges, 'Sharp')
  assert.equal(visualStyles.title.font, 'large')
  assert.equal(visualStyles.note.font, 'medium')
  assert.throws(() => visualStyle('toString'), /Unsupported/)
})

test('connector bend clicks stay outside editor binding halos; feedback stays off the primary segment', () => {
  const p = layoutDiagramPlan(graph, canvas)
  for (const route of p.routes)
    for (const point of route.points.slice(1, -1))
      for (const node of p.nodes) {
        const r = node.rect,
          d = Math.hypot(
            Math.max(r.x - point.x, 0, point.x - r.x - r.width),
            Math.max(r.y - point.y, 0, point.y - r.y - r.height)
          )
        assert.ok(d >= 36, `bend enters the binding halo of ${node.id}`)
      }
  const feedback = p.routes.at(-1)!
  assert.ok(feedback.points.length >= 4)
})

test('three responsibility sections fit a native side-panel viewport without dropping edges', () => {
  const plan = parseDiagramPlan({
    title: 'Notification delivery',
    sections: [
      { id: 'in', title: 'Ingress' },
      { id: 'proc', title: 'Processing' },
      { id: 'out', title: 'Delivery' }
    ],
    nodes: [
      { id: 'a', label: 'API Gateway', sectionId: 'in' },
      { id: 'b', label: 'Notification Service', sectionId: 'in' },
      { id: 'c', label: 'Message Queue', importance: 'primary', sectionId: 'proc' },
      { id: 'd', label: 'Worker Pool', sectionId: 'proc' },
      { id: 'e', label: 'Datastore', importance: 'supporting', sectionId: 'proc' },
      { id: 'f', label: 'Delivery Providers', sectionId: 'out' }
    ],
    edges: [
      { from: 'a', to: 'b', kind: 'primary' },
      { from: 'b', to: 'c', kind: 'primary' },
      { from: 'c', to: 'd', kind: 'primary' },
      { from: 'd', to: 'f', kind: 'primary' },
      { from: 'b', to: 'e', kind: 'secondary' },
      { from: 'd', to: 'e', kind: 'secondary' }
    ]
  })
  const positioned = layoutDiagramPlan(plan, { x: 0, y: 0, width: 1030, height: 880 })
  assert.equal(positioned.routes.length, 6)
  assert.equal(positioned.decorations!.filter((d) => d.kind === 'section').length, 3)
  for (const d of positioned.decorations!)
    assert.ok(
      d.rect.x >= 220 && d.rect.x + d.rect.width <= 1006 && d.rect.y >= 70 && d.rect.y + d.rect.height <= 840
    )
})

test('wrapped titles reserve their real height above section headings', () => {
  const title =
    'Distributed notification delivery architecture with independent processing and delivery responsibilities'
  const g = parseDiagramPlan({
    title,
    sections: [
      { id: 'a', title: 'Ingress' },
      { id: 'b', title: 'Processing' }
    ],
    nodes: [
      { id: 'api', label: 'API', sectionId: 'a' },
      { id: 'check', label: 'Validate', sectionId: 'a' },
      { id: 'q', label: 'Queue', sectionId: 'b' },
      { id: 'send', label: 'Send', sectionId: 'b' }
    ],
    edges: [
      { from: 'api', to: 'check' },
      { from: 'check', to: 'q' },
      { from: 'q', to: 'send' }
    ]
  })
  const measurements = Object.fromEntries(
    g.nodes.map((n) => [n.id, measureLabel(n.label, (s) => s.length * 11)])
  )
  measurements['@title'] = measureLabel(title, (s) => s.length * 14, {
    fontSize: 28,
    maxTextWidth: 600,
    freeText: true
  })
  const p = layoutDiagramPlan(g, { x: 0, y: 0, width: 1435, height: 1100 }, { measurements })
  const t = p.decorations!.find((d) => d.kind === 'title')!
  assert.ok(t.rect.height > 35)
  for (const heading of p.decorations!.filter((d) => d.kind === 'heading'))
    assert.ok(t.rect.y + t.rect.height <= heading.rect.y)
})

test('eight-node login flow with MFA and retry branches fits the native side panel', async () => {
  const { readFileSync } = await import('node:fs')
  const graph = parseDiagramPlan(JSON.parse(readFileSync(new URL('./fixtures/login-auth-plan.json', import.meta.url), 'utf8')))
  const canvas = { x: 0, y: 0, width: 1030, height: 880 }
  const p = layoutDiagramPlan(graph, canvas)
  assert.equal(p.routes.length, 10)
  for (const n of p.nodes) assert.ok(n.rect.x >= 220 && n.rect.x + n.rect.width <= 1006 && n.rect.y + n.rect.height <= 784)
  for (const [i, route] of p.routes.entries()) {
    for (const point of route.points) assert.ok(point.x >= 220 && point.x <= 1006 && point.y >= 70 && point.y <= 784)
    for (let j = 1; j < route.points.length; j++) for (const n of p.nodes) {
      if ((n.id === graph.edges[i]!.from && j === 1) || (n.id === graph.edges[i]!.to && j === route.points.length - 1)) continue
      assert.equal(segmentHitsRect(route.points[j - 1]!, route.points[j]!, n.rect), false)
    }
  }
})
