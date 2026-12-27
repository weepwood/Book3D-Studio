import type {LeafMotion} from './motion'
import {bindingSection,COLUMNS,clamp01,traceSheet,type Dimensions} from './section'

// Project the grabbed material point through a sweep once per gesture.
// A small linear term keeps corners controllable at grazing angles.
export function grabPath(c:Dimensions,motion:LeafMotion,materialU:number,
  project:(x:number,y:number,z:number)=>number,minWidth:number){
  const turn=motion.turn!
  const row=turn.grip,face=turn.drag>0?0:1
  const trace=new Float64Array(COLUMNS*3)
  const u=Math.max(.5,materialU)
  const segments=32
  const samples=Array.from({length:segments+1},(_,i)=>{
    const progress=i/segments
    const b=bindingSection(c,1,turn.lo+1+(turn.hi-turn.lo)*progress)
    const span={...turn,progress,lift:0,lo:turn.lo+1,hi:turn.hi+1}
    traceSheet(b,span,face?span.hi:span.lo,row,trace)
    let j=3
    while(j<trace.length-3&&trace[j+2]<u)j+=3
    const f=clamp01((u-trace[j-1])/(trace[j+2]-trace[j-1]))
    const at=(k:number)=>trace[k-3]+(trace[k]-trace[k-3])*f
    return project(at(j),b.pageHeight*row*.5,at(j+1))
  })
  const extent=Math.max(minWidth,samples[0]-samples[segments])
  const origin=samples[0]
  const distances=[0]
  for(let i=1;i<=segments;i++){
    const linear=extent*i/segments
    const d=linear*.28+Math.max(0,origin-samples[i])*.72
    distances.push(Math.max(distances[i-1]+.2*extent/segments,d))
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
