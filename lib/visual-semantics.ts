import type { DiagramPlan } from './diagram-plan'

export const visualStyles = {
  normal: {
    stroke: 'black',
    background: 'transparent',
    width: 'medium',
    line: 'Solid',
    rough: 'Artist',
    edges: 'Round',
    font: 'medium',
    align: 'center'
  },
  hero: {
    stroke: 'black',
    background: 'blue',
    width: 'bold',
    line: 'Solid',
    rough: 'Artist',
    edges: 'Round',
    font: 'medium',
    align: 'center'
  },
  support: {
    stroke: 'gray',
    background: 'transparent',
    width: 'thin',
    line: 'Dashed',
    rough: 'Architect',
    edges: 'Round',
    font: 'medium',
    align: 'center'
  },
  primary: {
    stroke: 'black',
    background: 'transparent',
    width: 'medium',
    line: 'Solid',
    rough: 'Artist',
    edges: 'Round',
    font: 'medium',
    align: 'center'
  },
  secondary: {
    stroke: 'gray',
    background: 'transparent',
    width: 'thin',
    line: 'Dashed',
    rough: 'Architect',
    edges: 'Round',
    font: 'medium',
    align: 'center'
  },
  feedback: {
    stroke: 'blue',
    background: 'transparent',
    width: 'thin',
    line: 'Dotted',
    rough: 'Architect',
    edges: 'Round',
    font: 'medium',
    align: 'center'
  },
  title: {
    stroke: 'black',
    background: 'transparent',
    width: 'medium',
    line: 'Solid',
    rough: 'Artist',
    edges: 'Round',
    font: 'large',
    align: 'left'
  },
  heading: {
    stroke: 'blue',
    background: 'transparent',
    width: 'thin',
    line: 'Solid',
    rough: 'Artist',
    edges: 'Round',
    font: 'medium',
    align: 'left'
  },
  note: {
    stroke: 'gray',
    background: 'transparent',
    width: 'thin',
    line: 'Solid',
    rough: 'Artist',
    edges: 'Round',
    font: 'medium',
    align: 'left'
  },
  section: {
    stroke: 'gray',
    background: 'transparent',
    width: 'thin',
    line: 'Dashed',
    rough: 'Architect',
    edges: 'Sharp',
    font: 'medium',
    align: 'left'
  }
} as const
export type VisualStyle = keyof typeof visualStyles
export function visualStyle(value: string = 'normal') {
  if (!Object.hasOwn(visualStyles, value)) throw new Error(`Unsupported visual style: ${value}`)
  return visualStyles[value as VisualStyle]
}

/** Stable longest-path primary flow. Explicit edge kinds guide, never delete, edges. */
export function analyzeFlow(plan: DiagramPlan) {
  const colors = new Map<string, number>(),
    feedback = new Set<number>()
  const visit = (id: string) => {
    colors.set(id, 1)
    plan.edges.forEach((e, i) => {
      if (e.from !== id) return
      if (colors.get(e.to) === 1 || e.kind === 'feedback') feedback.add(i)
      else if (!colors.has(e.to)) visit(e.to)
    })
    colors.set(id, 2)
  }
  plan.nodes.forEach((n) => {
    if (!colors.has(n.id)) visit(n.id)
  })
  const memo = new Map<string, { weight: number; ids: string[] }>()
  const path = (id: string): { weight: number; ids: string[] } => {
    if (memo.has(id)) return memo.get(id)!
    let best = { weight: 1, ids: [id] }
    plan.edges.forEach((edge, i) => {
      if (
        edge.from !== id ||
        feedback.has(i) ||
        edge.kind === 'secondary' ||
        (plan.nodes.find((n) => n.id === edge.to)?.importance === 'supporting' && edge.kind !== 'primary')
      )
        return
      const tail = path(edge.to),
        weight = tail.weight + (edge.kind === 'primary' ? 10 : 1)
      if (weight > best.weight) best = { weight, ids: [id, ...tail.ids] }
    })
    memo.set(id, best)
    return best
  }
  let spine: string[] = []
  let weight = 0
  for (const n of plan.nodes.filter((n) => n.role !== 'annotation' && n.importance !== 'supporting')) {
    const p = path(n.id)
    if (p.weight > weight) {
      weight = p.weight
      spine = p.ids
    }
  }
  const primaryEdges = new Set<number>()
  plan.edges.forEach((e, i) => {
    if (
      !feedback.has(i) &&
      (e.kind === 'primary' || spine.some((id, j) => id === e.from && spine[j + 1] === e.to))
    )
      primaryEdges.add(i)
  })
  // One hero accent creates hierarchy without turning every component into a badge.
  const hero = plan.nodes.find((n) => n.importance === 'primary' && n.role !== 'annotation')?.id
  const nodeStyles = new Map(
    plan.nodes.map(
      (n) =>
        [
          n.id,
          n.role === 'annotation'
            ? 'note'
            : n.id === hero
              ? 'hero'
              : n.importance === 'supporting'
                ? 'support'
                : 'normal'
        ] as const
    )
  )
  const edgeStyles: VisualStyle[] = plan.edges.map((e, i) =>
    feedback.has(i) ? 'feedback' : primaryEdges.has(i) ? 'primary' : 'secondary'
  )
  return { spine, feedback, primaryEdges, nodeStyles, edgeStyles }
}
