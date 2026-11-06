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
  const nodeWidth = Math.min(190, Math.max(130, Math.floor(canvas.width * 0.22)))
  const nodeHeight = Math.min(96, Math.max(72, Math.floor(canvas.height * 0.15)))
  const horizontalGap = Math.min(120, Math.max(56, Math.floor(canvas.width * 0.08)))
  const verticalGap = Math.min(100, Math.max(52, Math.floor(canvas.height * 0.09)))
  const columns = Math.max(1, Math.min(plan.nodes.length, Math.floor((canvas.width - 72 + horizontalGap) / (nodeWidth + horizontalGap))))
  const rows = Math.ceil(plan.nodes.length / columns)
  const contentWidth = columns * nodeWidth + (columns - 1) * horizontalGap
  const contentHeight = rows * nodeHeight + (rows - 1) * verticalGap
  const startX = canvas.x + Math.max(36, (canvas.width - contentWidth) / 2)
  const startY = canvas.y + Math.max(72, (canvas.height - contentHeight) / 2)

  return {
    ...plan,
    nodes: plan.nodes.map((node, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      return {
        ...node,
        rect: {
          x: startX + column * (nodeWidth + horizontalGap),
          y: startY + row * (nodeHeight + verticalGap),
          width: nodeWidth,
          height: nodeHeight
        }
      }
    })
  }
}
