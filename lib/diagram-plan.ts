import { analyzeFlow, type VisualStyle } from './visual-semantics'
import { semanticPlacement, sectionPlacements, decorationLayouts, compositionScore } from './semantic-layout'
import { DIAGRAM_STYLE, measureLabel, type LabelMeasurement } from './diagram-style'
import { routeConnector, type ConnectorRoute } from './diagram-routing'
import * as v from 'valibot'
import type { Rect } from './contracts'
import { CanvasmithError } from './errors'

const nodeSchema = v.object({
  id: v.pipe(v.string(), v.trim(), v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),
  label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(120)),
  role: v.optional(v.picklist(['process','store','external','annotation'])),
  importance: v.optional(v.picklist(['primary','normal','supporting'])),
  sectionId: v.optional(v.pipe(v.string(),v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/))),
  shape: v.optional(v.picklist(['rectangle', 'rounded-rectangle']))
})

const edgeSchema = v.object({
  from: v.pipe(v.string(), v.trim(), v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),
  to: v.pipe(v.string(), v.trim(), v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),
  label: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(80))),
  kind: v.optional(v.picklist(['primary','secondary','feedback']))
})

const planSchema = v.object({
  schemaVersion: v.optional(v.picklist([1,2])),
  sections: v.optional(v.pipe(v.array(v.object({id:v.pipe(v.string(),v.regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)),title:v.pipe(v.string(),v.trim(),v.minLength(1),v.maxLength(80))})),v.maxLength(4))),
  title: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(120))),
  nodes: v.pipe(v.array(nodeSchema), v.minLength(1), v.maxLength(12)),
  edges: v.pipe(v.array(edgeSchema), v.maxLength(24))
})

export type DiagramNode = v.InferOutput<typeof nodeSchema>
export type DiagramEdge = v.InferOutput<typeof edgeSchema>
export type DiagramPlan = v.InferOutput<typeof planSchema>
export type PositionedDiagramNode = DiagramNode & { rect: Rect; displayLabel: string; textMeasurement: LabelMeasurement; visualStyle?: VisualStyle }
export type PositionedDiagramPlan = Omit<DiagramPlan, 'nodes'> & { nodes: PositionedDiagramNode[]; canvas: Rect; routes: ConnectorRoute[]; edgeStyles?: VisualStyle[]; decorations?: DiagramDecoration[]; composition?: {candidate: string; score: number; primaryFlow: string[]}; renderContext?: { zoom: number; contextToken: string; styleVersion: string } }

export type DiagramDecoration = {kind:'title'|'heading'|'section';text?:string;rect:Rect;visualStyle:VisualStyle}

export type DiagramPlanSummary = {
  title: string
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  sections?: DiagramPlan['sections']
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
  const sectionIds = new Set<string>()
  for(const section of plan.sections??[]){if(sectionIds.has(section.id))throw new CanvasmithError('invalid_plan','Duplicate section ID.');sectionIds.add(section.id)}
  for(const node of plan.nodes){if(node.sectionId&&!sectionIds.has(node.sectionId))throw new CanvasmithError('invalid_plan',`Unknown section for ${node.id}.`)}
  const annotations = new Set(plan.nodes.filter(n=>n.role==='annotation').map(n=>n.id))
  const edgeIds = new Set<string>()
  for (const edge of plan.edges) {
    const key = `${edge.from}:${edge.to}`
    if (edgeIds.has(key)) throw new CanvasmithError('invalid_plan', `Duplicate connector ${edge.from} → ${edge.to}. Remove it.`)
    edgeIds.add(key)
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      throw new CanvasmithError('invalid_plan', 'The provider returned a connector that references an unknown node.')
    }
    if (annotations.has(edge.from)||annotations.has(edge.to))throw new CanvasmithError('invalid_plan','Annotations are free-standing notes and cannot be connector endpoints. Use a process node instead.')
    if (edge.from === edge.to) throw new CanvasmithError('invalid_plan', 'The provider returned a self-referencing connector.')
  }
  return plan
}

export function summarizeDiagramPlan(plan: DiagramPlan): DiagramPlanSummary {
  return {
    title: plan.title ?? 'Untitled diagram',
    nodes: plan.nodes.map(({id,label,shape,role,importance,sectionId}) => ({id,label,shape,role,importance,sectionId})),
    edges: plan.edges.map(edge => ({ ...edge })),
    sections:plan.sections?.map(section=>({...section})),
    nodeCount: plan.nodes.length,
    edgeCount: plan.edges.length
  }
}

export function layoutDiagramPlan(plan: DiagramPlan, canvas: Rect, options: { measurements?: Record<string, LabelMeasurement>; context?: { zoom?: number | null; contextToken: string } } = {}): PositionedDiagramPlan {
  plan = parseDiagramPlan(plan)
  if (![canvas.x, canvas.y, canvas.width, canvas.height].every(Number.isFinite) || canvas.width <= 0 || canvas.height <= 0) throw new CanvasmithError('invalid_plan', 'Canvas bounds are invalid. Reconnect.')
  // Excalidraw opens its style panel as soon as a drawing tool is activated.
  // Reserve its left-hand footprint; it intercepts gestures even over the canvas.
  const observedCanvas = { ...canvas }
  canvas = { ...canvas, x: canvas.x + 180, width: canvas.width - 180, height:canvas.height-56 }
  if (options.context && options.context.zoom !== 1) throw new CanvasmithError('invalid_plan', 'Confirm 100% editor zoom before laying out the diagram.')
  const measurements = new Map(plan.nodes.map(node => {
    // Offline callers/tests may use conservative metrics; the extension always
    // supplies measurements from the editor's loaded font via PREPARE_LAYOUT.
    if (options.measurements && !options.measurements[node.id]) throw new CanvasmithError('invalid_plan', `Missing font measurement for ${node.id}. Create a fresh plan.`)
    const measured = options.measurements?.[node.id] ?? measureLabel(node.label, text => [...text].length * 11.6)
    if (measured.originalText !== node.label || ![measured.width, measured.height, measured.textWidth, measured.textHeight].every(v => Number.isFinite(v) && v >= 0)) throw new CanvasmithError('invalid_plan', 'Label measurements are stale or invalid. Create a fresh plan.')
    return [node.id, measured] as const
  }))
  for(const [id,m] of Object.entries(options.measurements??{}))if(id.startsWith('@'))measurements.set(id,m)
  const flow = analyzeFlow(plan)
  for(const node of plan.nodes){if(flow.nodeStyles.get(node.id)==='hero'){const m=measurements.get(node.id)!;measurements.set(node.id,{...m,width:m.width+24,height:m.height+16})}}
  const titleReserve=plan.title?Math.max(90,(options.measurements?.['@title']?.textHeight??35)+54):0
  const graphCanvas = {...canvas,y:canvas.y+titleReserve,height:canvas.height-titleReserve}
  canvas=graphCanvas
  let horizontalGap = 80
  let verticalGap = 64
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
      if(edge.kind==='feedback'){feedback.add(edge);continue}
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

  const candidates: Array<Map<string, Rect>> = []
  const candidateNames: string[] = []
  for(const vertical of [false,true]){const candidate=semanticPlacement(plan,flow.spine,measurements,canvas,vertical);if(candidate){candidates.push(candidate);candidateNames.push(vertical?'primary-vertical':'primary-horizontal')}}
  for(const candidate of sectionPlacements(plan,measurements,canvas)){candidates.push(candidate);candidateNames.push('sections')}
  // Each layer has its own major-axis size; every node retains its own rectangle.
  const placement = (groups: DiagramNode[][], vertical: boolean) => {
    const major = groups.map(group => Math.max(...group.map(n => vertical ? measurements.get(n.id)!.height : measurements.get(n.id)!.width)))
    const minor = groups.map(group => group.reduce((sum,n) => sum + (vertical ? measurements.get(n.id)!.width : measurements.get(n.id)!.height),0) + (group.length-1)*(vertical ? horizontalGap : verticalGap))
    const totalMajor = major.reduce((a,b) => a+b,0) + (groups.length-1)*(vertical ? verticalGap : horizontalGap)
    const totalMinor = Math.max(...minor)
    const width = vertical ? totalMinor : totalMajor, height = vertical ? totalMajor : totalMinor
    if (width > canvas.width-120 || height > canvas.height-180) return
    const rects = new Map<string, Rect>()
    let majorOffset = 0
    groups.forEach((group,i) => {
      let minorOffset = (totalMinor-minor[i]!)/2
      group.forEach(node => {
        const m = measurements.get(node.id)!
        rects.set(node.id, {
          x: canvas.x+(canvas.width-width)/2 + (vertical ? minorOffset : majorOffset+(major[i]!-m.width)/2),
          y: canvas.y+(canvas.height-height)/2 + (vertical ? majorOffset+(major[i]!-m.height)/2 : minorOffset),
          width:m.width,height:m.height
        })
        minorOffset += (vertical ? m.width : m.height) + (vertical ? horizontalGap : verticalGap)
      })
      majorOffset += major[i]! + (vertical ? verticalGap : horizontalGap)
    })
    candidates.push(rects);candidateNames.push(vertical?'layers-vertical':'layers-horizontal')
  }
  const groups = orderedLayers.map(layer => columns.get(layer)!)
  for (const gap of [48, 64, 80, 104]) {
    horizontalGap = gap; verticalGap = gap
    placement(groups,false); placement(groups,true)
  }
  const ordered = groups.flat()
  for (const gap of [48, 80, 104]) {
  horizontalGap = gap; verticalGap = gap
  for (let cols = ordered.length; cols >= 1; cols--) {
    const rows: DiagramNode[][] = []
    for (let i=0;i<ordered.length;i+=cols) {
      const row = ordered.slice(i,i+cols)
      rows.push(rows.length%2 ? row.reverse() : row)
    }
    placement(rows,true)
  }
  }
  let best: PositionedDiagramPlan | undefined
  let bestScore=Infinity
  for (const [candidateIndex,rects] of candidates.entries()) {
    const decorations=decorationLayouts(plan,rects,observedCanvas,options.measurements)
    if(!decorations)continue
    const obstacles=[...rects.values(),...decorations.filter(d=>d.kind!=='section').map(d=>d.rect)]
    const nodes = plan.nodes.map(node => ({...node,rect:rects.get(node.id)!,displayLabel:measurements.get(node.id)!.displayText,textMeasurement:measurements.get(node.id)!,visualStyle:flow.nodeStyles.get(node.id)}))
    const routes: ConnectorRoute[] = []
    for (const edge of plan.edges) {
      const route = routeConnector(rects.get(edge.from)!,rects.get(edge.to)!,obstacles,canvas,routes,{feedback:flow.feedback.has(plan.edges.indexOf(edge))})
      if (!route) break
      routes.push(route)
    }
    if(routes.length!==plan.edges.length)continue
    const score=compositionScore(plan,rects,routes,flow.spine)+(candidateNames[candidateIndex]==='sections'?-100:0)
    if(score<bestScore){bestScore=score;best={...plan,nodes,canvas:observedCanvas,routes,decorations,edgeStyles:flow.edgeStyles,composition:{candidate:candidateNames[candidateIndex]!,score,primaryFlow:flow.spine},renderContext:options.context ? {zoom:options.context.zoom!,contextToken:options.context.contextToken,styleVersion:DIAGRAM_STYLE.version} : undefined}}
  }
  if(best)return best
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
