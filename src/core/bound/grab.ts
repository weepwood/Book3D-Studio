import type {LeafMotion} from './motion'
import {bindingSection,COLUMNS,clamp01,liftedProgress,smooth,traceSheet,type Dimensions,type Section} from './section'

// Keep a usable swipe near the sewn edge where the projected path is tiny.
// The screen-space bound is independent of which part of the sheet was hit.
export function gripWidth(width:number){return Math.max(110,Math.min(180,width*.32))}

// A lifted edge seen obliquely can cover a large angle in just a few
// pointer pixels. Ease in flick momentum separately from the actual drag.
const shortStroke=16
export function releaseSpeed(dx:number,speed:number){
  const limit=4*smooth((Math.abs(dx)-shortStroke)/shortStroke)
  return Math.max(-limit,Math.min(limit,speed))
}

// Both axes are strictly increasing. Inverting the same table for the
// initial contact and every subsequent move keeps a re-grab continuous.
function interpolate(axis:number[],values:number[],x:number){
  let lo=0,hi=axis.length-1
  while(hi-lo>1){
    const mid=(lo+hi)>>>1
    if(axis[mid]<x)lo=mid
    else hi=mid
  }
  const f=clamp01((x-axis[lo])/(axis[hi]-axis[lo]))
  return values[lo]+(values[hi]-values[lo])*f
}

// Project the grabbed material point through a sweep once per gesture.
// Bound the inverse slope from both ends where the sheet turns edge-on.
export function grabPath(c:Dimensions,motion:LeafMotion,materialU:number,
  project:(x:number,y:number,z:number,b:Section)=>number,minWidth:number,contact?:{row:number,back:boolean}){
  const turn=motion.turn!
  // A returning packet can be caught by its other face, at a different
  // height from the corner that originally set its twist.
  const row=contact?.row??turn.grip,back=contact?.back??(turn.drag<0)
  const trace=new Float64Array(COLUMNS*3)
  const u=clamp01(materialU)
  // While lifting towards the camera the material can initially project
  // away from a swipe. Compare one cm of rise to one cm of travel at
  // pickup. Only load a single sheet dragged from rest.
  if(!turn.pressure&&turn.p===(turn.drag>0?0:1)&&turn.hi-turn.lo===1&&u>.1){
    const b=bindingSection(c,1,motion.split)
    const x=turn.drag*b.length*u,y=b.pageHeight*row*.5
    const origin=project(x,y,0,b),width=project(x+1,y,0,b)-origin
    const rise=turn.drag*(project(x,y,1,b)-origin)
    // Even head-on, lifting a flat leaf shortens its projection only
    // quadratically. A light preload takes up those first few pixels.
    const ratio=width>0?rise/width:-1
    const load=Math.sqrt(smooth((ratio+.10)/.85))*smooth((u-.1)/.4)
    if(load>0){
      // At grazing angles the rise can project farther horizontally than
      // the pull. Start a rolling bend and carry it through any reversal.
      const roll=smooth((ratio-.8)/.4)
      const compression=smooth((ratio-1.45)/.43)
      turn.pressure={u,load}
      if(roll)turn.pressure.roll=roll
      if(compression)turn.pressure.compression=compression
      if(ratio>2.1)turn.pressure.edgeOn=smooth((ratio-2.1)/.95)
    }
  }
  const span={lo:turn.lo+1,hi:turn.hi+1,progress:0,lift:0,
    grip:turn.grip,drag:turn.drag,pressure:turn.pressure}
  // Stations depend on the binding dimensions alone. Locate the U
  // interval once, then integrate only up to its far edge.
  let j=0,f=0
  const sample=(progress:number)=>{
    const b=bindingSection(c,1,span.lo+(span.hi-span.lo)*progress)
    span.lift=motion.turnLift(progress)
    span.progress=liftedProgress(progress,span.lift)
    // Once located, only the two samples bracketing the finger are read.
    const right=j/3
    traceSheet(b,span,back?span.hi:span.lo,row,trace,j?right+1:COLUMNS,j?right-1:0)
    if(!j){
      j=3
      while(j<trace.length-3&&trace[j+2]<u)j+=3
      f=clamp01((u-trace[j-1])/(trace[j+2]-trace[j-1]))
    }
    const at=(k:number)=>trace[k-3]+(trace[k]-trace[k-3])*f
    return project(at(j),b.pageHeight*row*.5,at(j+1),b)
  }
  // On a thick spine the projected path can bend sharply near mid-turn.
  // Subdivide when the midpoint misses its chord by more than 0.6 CSS
  // pixels. Retain each sampled midpoint. At most 161 curve projections
  // plus the three tilt samples on initial pickup.
  const progress=[0],samples=[sample(0)]
  const append=(t:number,x:number,depth:number)=>{
    const n=progress.length-1
    if(depth){
      const mid=(progress[n]+t)*.5,y=sample(mid)
      if(Math.abs(y-(x+samples[n])*.5)>.6){
        append(mid,y,depth-1)
        append(t,x,depth-1)
        return
      }
      progress.push(mid)
      samples.push(y)
    }
    progress.push(t)
    samples.push(x)
  }
  const steps=20
  for(let i=1;i<=steps;i++)append(i/steps,sample(i/steps),3)
  const segments=progress.length-1
  const width=samples[0]-samples[segments]
  const extent=Math.max(2*shortStroke+1,minWidth*.55,width)
  const origin=samples[0]
  const distances=[0]
  // At an oblique angle a lifting tip can initially project *away* from
  // the finger. Bound the travel spent on that part even when zoomed in.
  // Retain the minimum swipe near the gutter on small touch screens.
  const slope=Math.max(Math.min(.14*extent,84),.26*minWidth)
  for(let i=1;i<=segments;i++){
    const t=progress[i],lo=distances[i-1]+slope*(t-progress[i-1])
    const d=width>0?origin-samples[i]+(extent-width)*t:extent*t
    distances.push(Math.min(extent-slope*(1-t),Math.max(lo,d)))
  }
  // On a narrow screen the inverse slope alone can still let a short
  // stroke cross halfway. Reserve half a pixel beyond it from both ends.
  // Ramp the extra distance in from 30% to 50% so ordinary pickups near
  // the gutter and the steepest permitted progress per pixel are unchanged.
  const extra=Math.max(0,shortStroke+.5-slope*.5)
  const guard=(t:number)=>slope*t+extra*smooth((t-.3)/.2)
  const raw=distances.slice()
  for(let i=1;i<segments;i++){
    const a=progress[i]-progress[i-1],b=progress[i+1]-progress[i]
    const left=(raw[i]-raw[i-1])/a,right=(raw[i+1]-raw[i])/b
    // Smooth the transition from the grazing-angle clamp to the traced arc.
    if(Math.min(left,right)<2*slope)distances[i]+=(right-left)*a*b/(a+b)*.5
    if(extra)distances[i]=Math.min(extent-guard(1-progress[i]),Math.max(guard(progress[i]),distances[i]))
  }
  const start=interpolate(progress,distances,turn.p)
  return (dx:number)=>interpolate(distances,progress,start-dx)
}
