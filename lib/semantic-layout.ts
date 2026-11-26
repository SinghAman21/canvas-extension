import { analyzeFlow } from './visual-semantics'
import type { Rect } from './contracts'
import type { DiagramPlan, DiagramDecoration } from './diagram-plan'
import type { LabelMeasurement } from './diagram-style'
import type { ConnectorRoute } from './diagram-routing'
import { segmentsCross } from './diagram-plan'
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
function centered(rects: Map<string, Rect>, canvas: Rect) {
  const all = [...rects.values()]
  if (!all.length) return
  const x = Math.min(...all.map((r) => r.x)),
    y = Math.min(...all.map((r) => r.y)),
    w = Math.max(...all.map((r) => r.x + r.width)) - x,
    h = Math.max(...all.map((r) => r.y + r.height)) - y
  if (w > canvas.width - 120 || h > canvas.height - 180) return
  return new Map(
    [...rects].map(([id, r]) => [
      id,
      {
        ...r,
        x: r.x - x + canvas.x + (canvas.width - w) / 2,
        y: r.y - y + canvas.y + (canvas.height - h) / 2
      }
    ])
  )
}
export function semanticPlacement(
  plan: DiagramPlan,
  spine: string[],
  sizes: Map<string, LabelMeasurement>,
  canvas: Rect,
  vertical: boolean
) {
  if (!spine.length) return
  const rects = new Map<string, Rect>(),
    mainCross = Math.max(...spine.map((id) => (vertical ? sizes.get(id)!.width : sizes.get(id)!.height)))
  let major = 0
  for (const id of spine) {
    const s = sizes.get(id)!
    rects.set(id, {
      x: vertical ? (mainCross - s.width) / 2 : major,
      y: vertical ? major : (mainCross - s.height) / 2,
      width: s.width,
      height: s.height
    })
    major += (vertical ? s.height : s.width) + 48
  }
  const extras = plan.nodes
    .filter((n) => !spine.includes(n.id))
    .map((node, index) => {
      const neighbors = plan.edges
        .flatMap((e) => (e.from === node.id ? [e.to] : e.to === node.id ? [e.from] : []))
        .filter((id) => rects.has(id))
      const anchor = neighbors.length
        ? neighbors.reduce((sum, id) => {
            const r = rects.get(id)!
            return sum + (vertical ? r.y + r.height / 2 : r.x + r.width / 2)
          }, 0) / neighbors.length
        : (major - 48) / 2
      return { node, index, anchor }
    })
    .sort((a, b) => a.anchor - b.anchor || a.index - b.index)
  let last = -Infinity
  for (const { node, anchor } of extras) {
    const s = sizes.get(node.id)!,
      length = vertical ? s.height : s.width,
      start = Math.max(anchor - length / 2, last + 48)
    rects.set(node.id, {
      x: vertical ? mainCross + 100 : start,
      y: vertical ? start : mainCross + 100,
      width: s.width,
      height: s.height
    })
    last = start + length
  }
  return centered(rects, canvas)
}
export function sectionPlacements(plan: DiagramPlan, sizes: Map<string, LabelMeasurement>, canvas: Rect) {
  if (!plan.sections?.length) return []
  const spine = analyzeFlow(plan).spine
  const groups = plan.sections
    .map((s) =>
      plan.nodes
        .filter((n) => n.sectionId === s.id)
        .sort(
          (a, b) =>
            (spine.includes(a.id) ? spine.indexOf(a.id) : 999) -
            (spine.includes(b.id) ? spine.indexOf(b.id) : 999)
        )
    )
    .filter((g) => g.length)
  const other = plan.nodes.filter((n) => !n.sectionId)
  if (other.length) groups.push(other)
  const candidates: Map<string, Rect>[] = []
  for (const vertical of [false, true]) {
    const rects = new Map<string, Rect>()
    let offset = 0
    for (const group of groups) {
      const label = plan.sections?.find((s) => s.id === group[0]?.sectionId)
      const heading = label ? (sizes.get(`@section:${label.id}`)?.textWidth ?? label.title.length * 11.6) : 0
      const cross = Math.max(
        vertical ? 0 : heading,
        ...group.map((n) => (vertical ? sizes.get(n.id)!.height : sizes.get(n.id)!.width))
      )
      let inner = 0
      for (const n of group) {
        const s = sizes.get(n.id)!
        rects.set(n.id, {
          x: vertical ? inner : offset + (cross - s.width) / 2,
          y: vertical ? offset + (cross - s.height) / 2 : inner,
          width: s.width,
          height: s.height
        })
        inner += (vertical ? s.width : s.height) + 48
      }
      offset += cross + 128
    }
    const result = centered(rects, {
      ...canvas,
      x: canvas.x + 24,
      y: canvas.y + 52,
      width: canvas.width - 48,
      height: canvas.height - 76
    })
    if (result) candidates.push(result)
  }
  return candidates
}
export function decorationLayouts(
  plan: DiagramPlan,
  rects: Map<string, Rect>,
  canvas: Rect,
  measurements?: Record<string, LabelMeasurement>
) {
  const decorations: DiagramDecoration[] = []
  if (plan.title) {
    const m = measurements?.['@title']
    const width = m?.textWidth ?? Math.min(canvas.width - 300, plan.title.length * 16),
      height = m?.textHeight ?? 35
    if (width > canvas.width - 300) return
    const x = Math.max(
      canvas.x + 240,
      Math.min(Math.min(...[...rects.values()].map((r) => r.x)), canvas.x + canvas.width - width - 24)
    )
    const y = Math.max(canvas.y + 110, Math.min(...[...rects.values()].map((r) => r.y)) - 90)
    decorations.push({
      kind: 'title',
      text: m?.displayText ?? plan.title,
      rect: { x, y, width, height },
      visualStyle: 'title'
    })
  }
  for (const section of plan.sections ?? []) {
    const members = plan.nodes.filter((n) => n.sectionId === section.id).map((n) => rects.get(n.id)!)
    if (!members.length) continue
    const x = Math.min(...members.map((r) => r.x)) - 24,
      y = Math.min(...members.map((r) => r.y)) - 56
    let box = {
      x,
      y,
      width: Math.max(...members.map((r) => r.x + r.width)) - x + 24,
      height: Math.max(...members.map((r) => r.y + r.height)) - y + 24
    }
    const m = measurements?.[`@section:${section.id}`],
      textWidth = m?.textWidth ?? section.title.length * 11.6
    if (box.width < textWidth + 32) {
      const extra = textWidth + 32 - box.width
      box = { ...box, x: box.x - extra / 2, width: box.width + extra }
    }
    if (m && m.textHeight > 32) {
      const extra = m.textHeight - 32
      box = { ...box, y: box.y - extra, height: box.height + extra }
    }
    if (
      box.x < canvas.x + 220 ||
      box.y < canvas.y + 70 ||
      box.x + box.width > canvas.x + canvas.width - 24 ||
      box.y + box.height > canvas.y + canvas.height - 40
    )
      return
    if (decorations.some((d) => d.kind === 'section' && overlap(d.rect, box))) return
    if (plan.nodes.some((n) => n.sectionId !== section.id && overlap(rects.get(n.id)!, box))) return
    if (textWidth > box.width - 24) return
    decorations.push({ kind: 'section', rect: box, visualStyle: 'section' })
    decorations.push({
      kind: 'heading',
      text: m?.displayText ?? section.title,
      rect: { x: box.x + 16, y: box.y + 12, width: textWidth, height: m?.textHeight ?? 25 },
      visualStyle: 'heading'
    })
  }
  const title = decorations.find(d => d.kind === 'title')
  const headings = decorations.filter(d => d.kind === 'heading')
  if (title && headings.length) {
    title.rect.y = Math.max(canvas.y + 110, Math.min(title.rect.y, Math.min(...headings.map(d => d.rect.y)) - title.rect.height - 24))
  }
  if (
    decorations.some(
      (d) =>
        d.kind === 'title' &&
        ([...rects.values()].some((r) => overlap(d.rect, r)) ||
          decorations.some((other) => other.kind === 'heading' && overlap(d.rect, other.rect)))
    )
  )
    return
  return decorations
}
/** Lower is better: continuity dominates bends; crossings are a cost, not an error. */
export function compositionScore(
  plan: DiagramPlan,
  rects: Map<string, Rect>,
  routes: ConnectorRoute[],
  spine: string[]
) {
  let score = 0
  const segments = routes.flatMap((r) =>
    r.points.slice(1).map((p, i) => ({ a: r.points[i]!, b: p, route: r }))
  )
  for (const [index, r] of routes.entries()) {
    const edge = plan.edges[index]!,
      primary = spine.some((id, i) => id === edge.from && spine[i + 1] === edge.to)
    score += (r.points.length - 2) * (primary ? 160 : 20)
    for (let i = 1; i < r.points.length; i++)
      score +=
        (Math.abs(r.points[i]!.x - r.points[i - 1]!.x) + Math.abs(r.points[i]!.y - r.points[i - 1]!.y)) *
        (primary ? 0.15 : 0.05)
  }
  for (let i = 0; i < segments.length; i++)
    for (let j = 0; j < i; j++)
      if (
        segments[i]!.route !== segments[j]!.route &&
        segmentsCross(segments[i]!.a, segments[i]!.b, segments[j]!.a, segments[j]!.b)
      )
        score += 160
  let direction: '' | 'x' | 'y' = ''
  let sign = 0
  for (let i = 1; i < spine.length; i++) {
    const a = rects.get(spine[i - 1]!)!,
      b = rects.get(spine[i]!)!,
      dx = b.x + b.width / 2 - a.x - a.width / 2,
      dy = b.y + b.height / 2 - a.y - a.height / 2
    const axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y',
      s = Math.sign(axis === 'x' ? dx : dy)
    if (direction && (axis !== direction || s !== sign)) score += 250
    direction = axis
    sign = s
  }
  // Side dependencies should stay near the primary components they touch.
  for (const e of plan.edges) {
    if (spine.includes(e.from) && !spine.includes(e.to)) {
      const a = rects.get(e.from)!,
        b = rects.get(e.to)!
      score += (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * 0.03
    }
  }
  return score
}
