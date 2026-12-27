import type {LeafMotion} from './motion'
import {bindingSection,COLUMNS,clamp01,traceSheet,type Dimensions} from './section'

// Keep a usable swipe near the sewn edge where the projected path is tiny.
// The screen-space bound is independent of which part of the sheet was hit.
export function gripWidth(width:number){return Math.max(110,Math.min(180,width*.32))}

// Project the grabbed material point through a sweep once per gesture.
// Bound the inverse slope from both ends where the sheet turns edge-on.
export function grabPath(c:Dimensions,motion:LeafMotion,materialU:number,
  project:(x:number,y:number,z:number)=>number,minWidth:number,contact?:{row:number,back:boolean}){
  const turn=motion.turn!
  // A returning packet can be caught by its other face, at a different
  // height from the corner that originally set its twist.
  const row=contact?.row??turn.grip,back=contact?.back??(turn.drag<0)
  const trace=new Float64Array(COLUMNS*3)
  const u=clamp01(materialU)
  const segments=32
  const samples=Array.from({length:segments+1},(_,i)=>{
    const progress=i/segments
    const b=bindingSection(c,1,turn.lo+1+(turn.hi-turn.lo)*progress)
    const span={...turn,progress,lift:0,lo:turn.lo+1,hi:turn.hi+1}
    traceSheet(b,span,back?span.hi:span.lo,row,trace)
    let j=3
    while(j<trace.length-3&&trace[j+2]<u)j+=3
    const f=clamp01((u-trace[j-1])/(trace[j+2]-trace[j-1]))
    const at=(k:number)=>trace[k-3]+(trace[k]-trace[k-3])*f
    return project(at(j),b.pageHeight*row*.5,at(j+1))
  })
  const width=samples[0]-samples[segments]
  const extent=Math.max(minWidth*.55,width)
  const origin=samples[0]
  const distances=[0]
  const step=Math.max(.22*extent,.26*minWidth)/segments
  for(let i=1;i<=segments;i++){
    const d=width>0?origin-samples[i]+(extent-width)*i/segments:extent*i/segments
    distances.push(Math.min(extent-step*(segments-i),Math.max(distances[i-1]+step,d)))
  }
  // Smooth the transition from the grazing-angle clamp to the traced arc.
  const raw=distances.slice()
  for(let i=1;i<segments;i++){
    distances[i]=(raw[i-1]+2*raw[i]+raw[i+1])/4
  }
  const a=turn.p*segments,base=Math.min(segments-1,Math.floor(a))
  const start=distances[base]+(a-base)*(distances[base+1]-distances[base])
  return (dx:number)=>{
    const d=start-dx
    let i=1
    while(i<segments && distances[i]<d)i++
    return clamp01((i-1+(d-distances[i-1])/(distances[i]-distances[i-1]))/segments)
  }
}
