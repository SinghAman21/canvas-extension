import type { ObservedContext } from './contracts'
import type { PositionedDiagramPlan } from './diagram-plan'

/** Keep the approved geometry unchanged when Chrome's own banner consumes height. */
export function approvedGeometryFits(plan: PositionedDiagramPlan, context: ObservedContext) {
  const a=plan.canvas,b=context.canvas
  if(a.x!==b.x||a.y!==b.y||a.width!==b.width||b.height>a.height||a.height-b.height>96)return false
  if(a.height===b.height)return true
  const inside=(x:number,y:number)=>x>=b.x+24&&x<=b.x+b.width-24&&y>=b.y+70&&y<=b.y+b.height-40
  return (plan.decorations??[]).every(d=>inside(d.rect.x,d.rect.y)&&inside(d.rect.x+d.rect.width,d.rect.y+d.rect.height))&&plan.nodes.every(n=>inside(n.rect.x,n.rect.y)&&inside(n.rect.x+n.rect.width,n.rect.y+n.rect.height))&&plan.routes.every(r=>r.points.every(p=>inside(p.x,p.y)))
}
