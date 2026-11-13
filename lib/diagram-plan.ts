import { routeConnector, type ConnectorRoute } from './diagram-routing'
import * as v from 'valibot'
import type { Rect } from './contracts'
import { CanvasmithError } from './errors'

const nodeSchema = v.object({
  id: v.pipe(v.string(), v.trim(), v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),
  label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(120)),
  shape: v.optional(v.picklist(['rectangle', 'rounded-rectangle']))
})

const edgeSchema = v.object({
  from: v.pipe(v.string(), v.trim(), v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),
  to: v.pipe(v.string(), v.trim(), v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),
  label: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(80)))
})

const planSchema = v.object({
  title: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(120))),
  nodes: v.pipe(v.array(nodeSchema), v.minLength(1), v.maxLength(12)),
  edges: v.pipe(v.array(edgeSchema), v.maxLength(24))
})

export type DiagramNode = v.InferOutput<typeof nodeSchema>
export type DiagramEdge = v.InferOutput<typeof edgeSchema>
export type DiagramPlan = v.InferOutput<typeof planSchema>
export type PositionedDiagramNode = DiagramNode & { rect: Rect }
export type PositionedDiagramPlan = Omit<DiagramPlan, 'nodes'> & { nodes: PositionedDiagramNode[]; canvas: Rect; routes: ConnectorRoute[] }

export type DiagramPlanSummary = {
  title: string
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  nodeCount: number
  edgeCount: number
}

export function parseDiagramPlan(value: unknown): DiagramPlan {
  let plan: DiagramPlan
  try {
    plan = v.parse(planSchema, value)
  } catch {
    throw new CanvasmithError('invalid_plan', 'The provider returned an invalid diagram plan. Try a simpler request.')
  }

  const ids = new Set<string>()
  for (const node of plan.nodes) {
    if (ids.has(node.id)) throw new CanvasmithError('invalid_plan', `The provider returned the duplicate node ID "${node.id}".`)
    ids.add(node.id)
  }
  const edgeIds = new Set<string>()
  for (const edge of plan.edges) {
    const key = `${edge.from}:${edge.to}`
    if (edgeIds.has(key)) throw new CanvasmithError('invalid_plan', `Duplicate connector ${edge.from} → ${edge.to}. Remove it.`)
    edgeIds.add(key)
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      throw new CanvasmithError('invalid_plan', 'The provider returned a connector that references an unknown node.')
    }
    if (edge.from === edge.to) throw new CanvasmithError('invalid_plan', 'The provider returned a self-referencing connector.')
  }
  return plan
}

export function summarizeDiagramPlan(plan: DiagramPlan): DiagramPlanSummary {
  return {
    title: plan.title ?? 'Untitled diagram',
    nodes: plan.nodes.map(({ id, label, shape }) => ({ id, label, shape })),
    edges: plan.edges.map(edge => ({ ...edge })),
    nodeCount: plan.nodes.length,
    edgeCount: plan.edges.length
  }
}

export function layoutDiagramPlan(plan: DiagramPlan, canvas: Rect): PositionedDiagramPlan {
  plan = parseDiagramPlan(plan)
  if (![canvas.x, canvas.y, canvas.width, canvas.height].every(Number.isFinite) || canvas.width <= 0 || canvas.height <= 0) throw new CanvasmithError('invalid_plan', 'Canvas bounds are invalid. Reconnect.')
  // Excalidraw opens its style panel as soon as a drawing tool is activated.
  // Reserve its left-hand footprint; it intercepts gestures even over the canvas.
  const observedCanvas = { ...canvas }
  canvas = { ...canvas, x: canvas.x + 180, width: canvas.width - 180 }
  // Wrap at word boundaries without changing label content. Long unbroken tokens
  // retain their width rather than silently clipping or dropping characters.
  plan = { ...plan, nodes: plan.nodes.map(node => ({ ...node, label: node.label.split('\n').flatMap(line => {
    const lines: string[] = []
    for (const word of line.split(/ +/)) {
      const last = lines.length - 1
      if (last >= 0 && [...lines[last]!, ...word].length + 1 <= 22) lines[last] += ` ${word}`
      else lines.push(word)
    }
    return lines
  }).join('\n') })) }
  // Conservative readable text budget: 20px editor font, 13px per character,
  // explicit lines only. Never shrink text or depend on editor auto-wrapping.
  const nodeWidth = Math.max(160, ...plan.nodes.map(n => Math.max(...n.label.split('\n').map(l => [...l].length)) * 13 + 40))
  const nodeHeight = Math.max(80, ...plan.nodes.map(n => n.label.split('\n').length * 28 + 32))
  const horizontalGap = 80
  const verticalGap = 64
  const nodeOrder = new Map(plan.nodes.map((node, index) => [node.id, index]))
  const predecessors = new Map(plan.nodes.map(node => [node.id, [] as string[]]))
  const successors = new Map(plan.nodes.map(node => [node.id, [] as string[]]))
  // Remove DFS feedback edges from ranking only; retain and route every edge.
  // This gives cycles a stable primary flow instead of arbitrary far-right layers.
  const feedback = new Set<DiagramEdge>()
  const state = new Map<string, number>()
  const visit = (id: string) => {
    state.set(id,1)
    for (const edge of plan.edges.filter(e => e.from === id)) {
      if (state.get(edge.to) === 1) feedback.add(edge)
      else if (!state.has(edge.to)) visit(edge.to)
    }
    state.set(id,2)
  }
  for (const node of plan.nodes) if (!state.has(node.id)) visit(node.id)
  for (const edge of plan.edges) {
    if (feedback.has(edge)) continue
    predecessors.get(edge.to)!.push(edge.from)
    successors.get(edge.from)!.push(edge.to)
  }

  // Kahn's traversal gives every acyclic dependency a stable left-to-right layer.
  // DFS feedback edges are excluded from ranking and routed as return connectors.
  const indegree = new Map(plan.nodes.map(node => [node.id, predecessors.get(node.id)!.length]))
  const ready = plan.nodes.filter(node => indegree.get(node.id) === 0).map(node => node.id)
  const layers = new Map<string, number>()
  while (ready.length) {
    ready.sort((left, right) => nodeOrder.get(left)! - nodeOrder.get(right)!)
    const id = ready.shift()!
    const layer = layers.get(id) ?? 0
    layers.set(id, layer)
    for (const target of successors.get(id)!) {
      layers.set(target, Math.max(layers.get(target) ?? 0, layer + 1))
      const nextIndegree = indegree.get(target)! - 1
      indegree.set(target, nextIndegree)
      if (nextIndegree === 0) ready.push(target)
    }
  }

  const columns = new Map<number, DiagramNode[]>()
  for (const node of plan.nodes) {
    const layer = layers.get(node.id)!
    const column = columns.get(layer) ?? []
    column.push(node)
    columns.set(layer, column)
  }
  const orderedLayers = [...columns.keys()].sort((left, right) => left - right)
  // Four alternating barycenter sweeps (Sugiyama-style layered ordering).
  // Tie-break on provider order for deterministic output. Routing is validated below;
  // this heuristic reduces crossings but does not promise a planar embedding.
  for (let sweep = 0; sweep < 4; sweep++) {
    const forward = sweep % 2 === 0
    for (const layer of forward ? orderedLayers : [...orderedLayers].reverse()) {
      const positions = new Map<string, number>()
      for (const column of columns.values()) column.forEach((node, row) => positions.set(node.id, row))
      const neighbors = forward ? predecessors : successors
      const score = (id: string) => {
        const list = neighbors.get(id)!
        return list.length ? list.reduce((sum, id) => sum + positions.get(id)!, 0) / list.length : positions.get(id)!
      }
      columns.get(layer)!.sort((a,b) => score(a.id)-score(b.id) || nodeOrder.get(a.id)!-nodeOrder.get(b.id)!)
    }
  }

  const maxRows = Math.max(...[...columns.values()].map(column => column.length))
  const candidates: Array<Map<string, Rect>> = []
  // Try both dependency-layer orientations before folding a long primary flow.
  for (const vertical of [false, true]) {
    const width = vertical ? maxRows * nodeWidth + (maxRows-1)*horizontalGap : orderedLayers.length*nodeWidth+(orderedLayers.length-1)*horizontalGap
    const height = vertical ? orderedLayers.length*nodeHeight+(orderedLayers.length-1)*verticalGap : maxRows*nodeHeight+(maxRows-1)*verticalGap
    if (width > canvas.width-120 || height > canvas.height-180) continue
    const rects = new Map<string, Rect>()
    orderedLayers.forEach((layer, i) => {
      const column = columns.get(layer)!
      column.forEach((node,j) => rects.set(node.id, {
        x: canvas.x+(canvas.width-width)/2 + (vertical ? j*(nodeWidth+horizontalGap)+(maxRows-column.length)*(nodeWidth+horizontalGap)/2 : i*(nodeWidth+horizontalGap)),
        y: canvas.y+(canvas.height-height)/2 + (vertical ? i*(nodeHeight+verticalGap) : j*(nodeHeight+verticalGap)+(maxRows-column.length)*(nodeHeight+verticalGap)/2),
        width:nodeWidth, height:nodeHeight
      }))
    })
    candidates.push(rects)
  }
  // Boustrophedon rows use viewport height for long flows without shrinking text.
  const ordered = orderedLayers.flatMap(layer => columns.get(layer)!)
  for (let cols = Math.min(ordered.length, Math.floor((canvas.width-120+horizontalGap)/(nodeWidth+horizontalGap))); cols >= 1; cols--) {
    const rows = Math.ceil(ordered.length/cols)
    const width = cols*nodeWidth+(cols-1)*horizontalGap
    const height = rows*nodeHeight+(rows-1)*verticalGap
    if (height > canvas.height-180) continue
    const rects = new Map<string, Rect>()
    ordered.forEach((node,i) => {
      const row = Math.floor(i/cols), column = row%2 ? cols-1-i%cols : i%cols
      rects.set(node.id,{x:canvas.x+(canvas.width-width)/2+column*(nodeWidth+horizontalGap), y:canvas.y+(canvas.height-height)/2+row*(nodeHeight+verticalGap), width:nodeWidth,height:nodeHeight})
    })
    candidates.push(rects)
  }
  for (const rects of candidates) {
    const nodes = plan.nodes.map(node => ({...node,rect:rects.get(node.id)!}))
    const routes: ConnectorRoute[] = []
    for (const edge of plan.edges) {
      const route = routeConnector(rects.get(edge.from)!,rects.get(edge.to)!,[...rects.values()],canvas,routes)
      if (!route) break
      routes.push(route)
    }
    if (routes.length === plan.edges.length) return {...plan,nodes,canvas:observedCanvas,routes}
  }
  throw new CanvasmithError('invalid_plan', candidates.length
    ? 'The nodes fit, but there is not enough space between them to route a connector. Try a larger canvas or fewer nodes.'
    : 'The diagram cannot fit at readable size after trying horizontal, vertical, and folded flows. Shorten labels or split the diagram.')

}

export type Point = { x: number; y: number }
// Select facing ports, including backward and vertical relationships explicitly.
export function routeBetween(a: Rect, b: Rect) {
  if (b.x >= a.x + a.width) return { from: { x: a.x + a.width, y: a.y + a.height / 2 }, to: { x: b.x, y: b.y + b.height / 2 } }
  if (a.x >= b.x + b.width) return { from: { x: a.x, y: a.y + a.height / 2 }, to: { x: b.x + b.width, y: b.y + b.height / 2 } }
  const down = b.y >= a.y + a.height
  return { from: { x: a.x + a.width / 2, y: down ? a.y + a.height : a.y }, to: { x: b.x + b.width / 2, y: down ? b.y : b.y + b.height } }
}
export function segmentsCross(a: Point, b: Point, c: Point, d: Point) {
  const cross = (p: Point, q: Point, r: Point) => (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)
  const on = (p: Point, q: Point, r: Point) => r.x >= Math.min(p.x,q.x) && r.x <= Math.max(p.x,q.x) && r.y >= Math.min(p.y,q.y) && r.y <= Math.max(p.y,q.y)
  const x = cross(a,b,c), y = cross(a,b,d), z = cross(c,d,a), w = cross(c,d,b)
  // Shared ports on a node are allowed; all other intersections are rejected.
  if ([a,b].some(p => [c,d].some(q => p.x === q.x && p.y === q.y))) {
    if (x !== 0 || y !== 0) return false
    const overlapX = Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x)) - Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x))
    const overlapY = Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y)) - Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y))
    return overlapX > 0 || overlapY > 0
  }
  return (x*y < 0 && z*w < 0) || (x === 0 && on(a,b,c)) || (y === 0 && on(a,b,d)) || (z === 0 && on(c,d,a)) || (w === 0 && on(c,d,b))
}
export function segmentHitsRect(a: Point, b: Point, r: Rect) {
  // Expanded obstacle reserves clearance from arrow stroke and rough shape outline.
  const x = r.x - 8, y = r.y - 8, right = r.x+r.width+8, bottom = r.y+r.height+8
  const inside = (p: Point) => p.x >= x && p.x <= right && p.y >= y && p.y <= bottom
  const corners = [{x,y},{x:right,y},{x:right,y:bottom},{x,y:bottom}]
  return inside(a) || inside(b) || corners.some((p,i) => segmentsCross(a,b,p,corners[(i+1)%4]!))
}
