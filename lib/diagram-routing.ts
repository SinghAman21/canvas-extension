import type { Rect } from './contracts'
import { segmentHitsRect, segmentsCross, type Point } from './diagram-plan'

export type ConnectorRoute = { from: Point; to: Point; points: Point[] }
const same = (a: Point,b: Point) => a.x === b.x && a.y === b.y
function ports(r: Rect) {
  return [
    [{x:r.x+r.width-4,y:r.y+r.height/2},{x:r.x+r.width+48,y:r.y+r.height/2}],
    [{x:r.x+4,y:r.y+r.height/2},{x:r.x-48,y:r.y+r.height/2}],
    [{x:r.x+r.width/2,y:r.y+r.height-4},{x:r.x+r.width/2,y:r.y+r.height+48}],
    [{x:r.x+r.width/2,y:r.y+4},{x:r.x+r.width/2,y:r.y-48}]
  ] as Array<[Point,Point]>
}

// Rectilinear visibility grid + Dijkstra search. Direction is part of each
// state so bends can be penalized. Crossings incur cost, never invalidate a graph.
// Rectangles are hard obstacles, including source/target except the port stubs.
export function routeConnector(source: Rect,target: Rect,obstacles: Rect[],canvas: Rect,previous: ConnectorRoute[], options:{feedback?:boolean} = {}): ConnectorRoute | undefined {
  // Aligned nodes need no bend clicks or outer port stubs, even in small gaps.
  if(!options.feedback){
    const a=ports(source),b=ports(target)
    let direct:[Point,Point]|undefined
    if(source.x+source.width/2===target.x+target.width/2)direct=source.y<target.y?[a[2]![0],b[3]![0]]:[a[3]![0],b[2]![0]]
    else if(source.y+source.height/2===target.y+target.height/2)direct=source.x<target.x?[a[0]![0],b[1]![0]]:[a[1]![0],b[0]![0]]
    if(direct&&!obstacles.some(r=>r!==source&&r!==target&&segmentHitsRect(direct![0],direct![1],r)))return {from:direct[0],to:direct[1],points:direct}
  }
  const horizontalReturn=Math.abs(source.x-target.x)>=Math.abs(source.y-target.y)
  const allowed=(rect:Rect)=>options.feedback?ports(rect).sort((a,b)=>{const preferred=(p:[Point,Point])=>horizontalReturn? p[0].x===p[1].x:p[0].y===p[1].y;return Number(preferred(b))-Number(preferred(a))}):ports(rect)
  const starts=allowed(source), ends=allowed(target)
  const xs=new Set<number>([canvas.x+60,canvas.x+canvas.width-24])
  const ys=new Set<number>([canvas.y+70,canvas.y+canvas.height-40])
  for(const r of obstacles){xs.add(r.x-48);xs.add(r.x+r.width+48);ys.add(r.y-48);ys.add(r.y+r.height+48)}
  for(const [,p] of [...starts,...ends]){xs.add(p.x);ys.add(p.y)}
  const xx=[...xs].filter(x=>x>=canvas.x+60&&x<=canvas.x+canvas.width-20).sort((a,b)=>a-b)
  const yy=[...ys].filter(y=>y>=canvas.y+60&&y<=canvas.y+canvas.height-30).sort((a,b)=>a-b)
  const point=(index:number):Point=>({x:xx[index%xx.length]!,y:yy[Math.floor(index/xx.length)]!})
  const index=(p:Point)=>xx.indexOf(p.x)+yy.indexOf(p.y)*xx.length
  const clear=(a:Point,b:Point)=>!obstacles.some(r=>segmentHitsRect(a,b,r))
  const safeTurn=(p:Point)=>obstacles.every(r=>Math.hypot(Math.max(r.x-p.x,0,p.x-r.x-r.width),Math.max(r.y-p.y,0,p.y-r.y-r.height))>=36)
  const distances=new Map<string,number>(), parents=new Map<string,string>()
  const open:Array<{key:string;index:number;dir:number;cost:number}>=[]
  const validStarts=starts.filter(([,p])=>xx.includes(p.x)&&yy.includes(p.y)&&clear(p,p))
  for(const [port,p] of validStarts){const i=index(p),dir=port.x===p.x?2:1,key=`${i}:${dir}`;distances.set(key,0);open.push({key,index:i,dir,cost:0})}
  let winner:string|undefined
  while(open.length){
    open.sort((a,b)=>a.cost-b.cost||a.index-b.index||a.dir-b.dir)
    const current=open.shift()!
    if(current.cost!==distances.get(current.key))continue
    const a=point(current.index)
    if(ends.some(([port,p])=>same(p,a)&&current.dir===(port.x===p.x?2:1))){winner=current.key;break}
    const xi=current.index%xx.length,yi=Math.floor(current.index/xx.length)
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]] as const){
      if(xi+dx<0||xi+dx>=xx.length||yi+dy<0||yi+dy>=yy.length)continue
      const next=current.index+dx+dy*xx.length,b=point(next)
      if(!clear(a,b))continue
      const dir=dx?1:2,key=`${next}:${dir}`
      // Excalidraw auto-finishes clicks inside a shape's binding halo.
      // Straight travel may pass a node; intermediate click turns must stay clear.
      if(current.dir!==dir&&!safeTurn(a))continue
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
