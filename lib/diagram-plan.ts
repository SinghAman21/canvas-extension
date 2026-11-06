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
export type PositionedDiagramPlan = Omit<DiagramPlan, 'nodes'> & { nodes: PositionedDiagramNode[] }

export type DiagramPlanSummary = {
  title: string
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
  for (const edge of plan.edges) {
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
    nodeCount: plan.nodes.length,
    edgeCount: plan.edges.length
  }
}

export function layoutDiagramPlan(plan: DiagramPlan, canvas: Rect): PositionedDiagramPlan {
  const nodeWidth = Math.min(200, Math.max(140, Math.floor(canvas.width * 0.18)))
  const nodeHeight = Math.min(96, Math.max(72, Math.floor(canvas.height * 0.13)))
  const horizontalGap = Math.min(150, Math.max(82, Math.floor(canvas.width * 0.1)))
  const verticalGap = Math.min(96, Math.max(48, Math.floor(canvas.height * 0.07)))
  const nodeOrder = new Map(plan.nodes.map((node, index) => [node.id, index]))
  const predecessors = new Map(plan.nodes.map(node => [node.id, [] as string[]]))
  const successors = new Map(plan.nodes.map(node => [node.id, [] as string[]]))
  for (const edge of plan.edges) {
    predecessors.get(edge.to)!.push(edge.from)
    successors.get(edge.from)!.push(edge.to)
  }

  // Kahn's traversal gives every acyclic dependency a stable left-to-right layer.
  // Nodes participating in a cycle are assigned after the acyclic frontier, keeping
  // their ordering deterministic without pretending the cycle can be topologically sorted.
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
  let lastLayer = Math.max(0, ...layers.values())
  for (const node of plan.nodes) {
    if (!layers.has(node.id)) layers.set(node.id, ++lastLayer)
  }

  const columns = new Map<number, DiagramNode[]>()
  for (const node of plan.nodes) {
    const layer = layers.get(node.id)!
    const column = columns.get(layer) ?? []
    column.push(node)
    columns.set(layer, column)
  }
  const orderedLayers = [...columns.keys()].sort((left, right) => left - right)
  for (const layer of orderedLayers) {
    columns.get(layer)!.sort((left, right) => {
      const leftParents = predecessors.get(left.id)!
      const rightParents = predecessors.get(right.id)!
      const average = (parents: string[]) => parents.length
        ? parents.reduce((sum, parent) => sum + (nodeOrder.get(parent) ?? 0), 0) / parents.length
        : nodeOrder.get(parents[0] ?? '') ?? 0
      return average(leftParents) - average(rightParents) || nodeOrder.get(left.id)! - nodeOrder.get(right.id)!
    })
  }

  const contentWidth = orderedLayers.length * nodeWidth + Math.max(0, orderedLayers.length - 1) * horizontalGap
  const maxRows = Math.max(...[...columns.values()].map(column => column.length))
  const contentHeight = maxRows * nodeHeight + Math.max(0, maxRows - 1) * verticalGap
  const startX = canvas.x + Math.max(36, (canvas.width - contentWidth) / 2)
  const startY = canvas.y + Math.max(54, (canvas.height - contentHeight) / 2)
  const positioned = new Map<string, PositionedDiagramNode>()

  orderedLayers.forEach((layer, columnIndex) => {
    const column = columns.get(layer)!
    const columnHeight = column.length * nodeHeight + Math.max(0, column.length - 1) * verticalGap
    const columnY = startY + Math.max(0, (contentHeight - columnHeight) / 2)
    column.forEach((node, rowIndex) => positioned.set(node.id, {
      ...node,
      rect: {
        x: startX + columnIndex * (nodeWidth + horizontalGap),
        y: columnY + rowIndex * (nodeHeight + verticalGap),
        width: nodeWidth,
        height: nodeHeight
      }
    }))
  })

  return { ...plan, nodes: plan.nodes.map(node => positioned.get(node.id)!) }
}
