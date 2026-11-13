import type { Rect } from './contracts'
import { segmentHitsRect, segmentsCross, type Point } from './diagram-plan'

export type ConnectorRoute = { from: Point; to: Point; points: Point[] }
const same = (a: Point,b: Point) => a.x === b.x && a.y === b.y
function ports(r: Rect) {
  return [
    [{x:r.x+r.width,y:r.y+r.height/2},{x:r.x+r.width+20,y:r.y+r.height/2}],
    [{x:r.x,y:r.y+r.height/2},{x:r.x-20,y:r.y+r.height/2}],
    [{x:r.x+r.width/2,y:r.y+r.height},{x:r.x+r.width/2,y:r.y+r.height+20}],
    [{x:r.x+r.width/2,y:r.y},{x:r.x+r.width/2,y:r.y-20}]
  ] as Array<[Point,Point]>
}

// Rectilinear visibility grid + Dijkstra search. Direction is part of each
// state so bends can be penalized. Crossings incur cost, never invalidate a graph.
// Rectangles are hard obstacles, including source/target except the port stubs.
export function routeConnector(source: Rect,target: Rect,obstacles: Rect[],canvas: Rect,previous: ConnectorRoute[]): ConnectorRoute | undefined {
  const starts=ports(source), ends=ports(target)
  const xs=new Set<number>([canvas.x+24,canvas.x+canvas.width-24])
  const ys=new Set<number>([canvas.y+70,canvas.y+canvas.height-40])
  for(const r of obstacles){xs.add(r.x-20);xs.add(r.x+r.width+20);ys.add(r.y-20);ys.add(r.y+r.height+20)}
  for(const [,p] of [...starts,...ends]){xs.add(p.x);ys.add(p.y)}
  const xx=[...xs].filter(x=>x>=canvas.x+20&&x<=canvas.x+canvas.width-20).sort((a,b)=>a-b)
  const yy=[...ys].filter(y=>y>=canvas.y+60&&y<=canvas.y+canvas.height-30).sort((a,b)=>a-b)
  const point=(index:number):Point=>({x:xx[index%xx.length]!,y:yy[Math.floor(index/xx.length)]!})
  const index=(p:Point)=>xx.indexOf(p.x)+yy.indexOf(p.y)*xx.length
  const clear=(a:Point,b:Point)=>!obstacles.some(r=>segmentHitsRect(a,b,r))
  const distances=new Map<string,number>(), parents=new Map<string,string>()
  const open:Array<{key:string;index:number;dir:number;cost:number}>=[]
  const validStarts=starts.filter(([,p])=>xx.includes(p.x)&&yy.includes(p.y)&&clear(p,p))
  for(const [,p] of validStarts){const i=index(p),key=`${i}:0`;distances.set(key,0);open.push({key,index:i,dir:0,cost:0})}
  let winner:string|undefined
  while(open.length){
    open.sort((a,b)=>a.cost-b.cost||a.index-b.index||a.dir-b.dir)
    const current=open.shift()!
    if(current.cost!==distances.get(current.key))continue
    const a=point(current.index)
    if(ends.some(([,p])=>same(p,a))){winner=current.key;break}
    const xi=current.index%xx.length,yi=Math.floor(current.index/xx.length)
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]] as const){
      if(xi+dx<0||xi+dx>=xx.length||yi+dy<0||yi+dy>=yy.length)continue
      const next=current.index+dx+dy*xx.length,b=point(next)
      if(!clear(a,b))continue
      const dir=dx?1:2,key=`${next}:${dir}`
      const crossings=previous.reduce((n,r)=>n+r.points.slice(1).filter((p,i)=>segmentsCross(a,b,r.points[i]!,p)).length,0)
      const cost=current.cost+Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+(current.dir&&current.dir!==dir?35:0)+crossings*180
      if(cost >= (distances.get(key)??Infinity))continue
      distances.set(key,cost);parents.set(key,current.key);open.push({key,index:next,dir,cost})
    }
  }
  if(!winner)return
  const path:Point[]=[]
  for(let key:string|undefined=winner;key;key=parents.get(key))path.unshift(point(Number(key.split(':')[0])))
  const from=validStarts.find(([,p])=>same(p,path[0]!))![0]
  const to=ends.find(([,p])=>same(p,path.at(-1)!))![0]
  const all=[from,...path,to],points:Point[]=[]
  for(const p of all){
    if(points.length>=2){const a=points.at(-2)!,b=points.at(-1)!;if((a.x===b.x&&b.x===p.x)||(a.y===b.y&&b.y===p.y))points.pop()}
    if(!points.length||!same(points.at(-1)!,p))points.push(p)
  }
  return {from,to,points}
}
