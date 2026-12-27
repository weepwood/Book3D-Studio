import {boundLeaves} from '../binding'
import type {BookConfig} from '../schema'

export const clamp01=(n:number)=>Math.min(1,Math.max(0,n))
export const smooth=(n:number)=>{const t=clamp01(n);return t*t*(3-2*t)}

// Coordinates in centimetres. +x runs from the binding to the right edge,
// +y up the spine and +z toward the reader. Both boundaries describe a
// physical leaf; printed pages are textures on its two opposite faces.
export type Span={
  lo:number
  hi:number
  progress:number
  drag:number
  grip:number
  lift:number
}
// Lift the angle slightly to separate an idle corner from the stack.
// Only actual turning progress should drive the lag in the free sheet.
const liftOffset=.022
export const liftedProgress=(p:number,lift:number)=>clamp01(p+lift*liftOffset)

export type Dimensions=Pick<BookConfig,'width'|'height'|'thickness'|'boardThickness'|'pageCount'|'pageInset'|'pageCurl'|'pageCorner'|'coverFlex'>

export function bindingSection(c:Dimensions,opening:number,split:number){
  const leaves=boundLeaves(c.pageCount)
  const width=c.width*.1,height=c.height*.1,board=c.boardThickness*.1
  const halfCore=c.thickness*.05-board
  // A small paper/lining clearance also accommodates the faceted hinge.
  const stock=halfCore-.009
  const sheet=2*stock/leaves
  const length=width-c.pageInset*.1
  const pageHeight=height-c.pageInset*.2
  const hinge=Math.max(board*3.6, Math.min(width*.115,1.21-.34*c.coverFlex))
  opening=clamp01(opening)
  const aperture=opening*(Math.PI+.085)
  // A thin binding stays nearly flat. For a very thick short book the
  // spine rolls toward the heavier side so the inner layers still fit.
  const weight=clamp01(split/leaves)
  const balance=smooth((halfCore/length-.035)/.29)
  const back=aperture*(.5+(weight-.5)*(.18+.82*balance))
  const tilt=back-(aperture-Math.PI*opening)*.5
  return {leaves,width,height,board,halfCore,stock,sheet,length,pageHeight,hinge,
    opening,aperture,back,tilt,cos:Math.cos(tilt),sin:Math.sin(tilt),curl:c.pageCurl,corner:c.pageCorner}
}
export type Section=ReturnType<typeof bindingSection>

export const HINGE_STEPS=20, BODY_STEPS=32, COLUMNS=HINGE_STEPS+BODY_STEPS+1
// Ease out of the dense joint gradually. An immediate jump in spacing can
// fold the first edge triangle back across a thin landscape leaf.
const stations=Array.from({length:BODY_STEPS+1},(_,i)=>{
  const t=i/BODY_STEPS
  return .06*t+.94*t*t*(1.8-.8*t)
})

// Circular offset curves. A layer closer to the centre of the bend has
// a shorter arc. Subtract the actual arc length before advancing along
// the sheet, so no layer stretches to match a neighbour's fore-edge.
export function arcLength(b:Section,angle:number,depth:number){
  return b.hinge+(b.halfCore-Math.sign(angle)*depth)*Math.abs(angle)
}

// The sewn edge is shared exactly. At separate internal faces allow a
// quarter micron per side for the paper surface. Without this clearance
// a sub-degree turn can round two very different slopes onto the same
// Float32 triangle. Never change the thickness of the outside envelope.
export function layerDepth(b:Section,span:Span,boundary:number){
  const clearance=boundary===0||boundary===b.leaves?0:boundary===span.lo?-.000025:.000025
  return b.stock-boundary*b.sheet+clearance
}

export type Point={x:number,z:number}
export function hingePoint(b:Section,angle:number,depth:number,t:number,out:Point){
  const a=angle*t
  const len=arcLength(b,angle,depth)*t
  const r=Math.abs(a)<1e-7?len:len*Math.sin(a)/a
  const d=depth+(Math.abs(a)<1e-7?len*a*.5:len*2*Math.sin(a*.5)**2/a)
  out.x=r*b.cos-d*b.sin
  out.z=r*b.sin+d*b.cos
}

export function boardPoint(b:Section,front:boolean,distance:number,depth:number,out:Point){
  const angle=(front?b.aperture:0)-b.back
  if(distance<0){
    out.x=distance*b.cos-depth*b.sin
    out.z=distance*b.sin+depth*b.cos
    return
  }
  hingePoint(b,angle,depth,Math.min(1,distance/b.hinge),out)
  if(distance>b.hinge){
    out.x+=(distance-b.hinge)*Math.cos(angle+b.tilt)
    out.z+=(distance-b.hinge)*Math.sin(angle+b.tilt)
  }
}

// Three packed values per station: x, z and the unrolled material U.
// The same samples are consumed by visible faces, edge walls, raycasts
// and the renderer's depth pass.
export function traceSheet(b:Section,span:Span,boundary:number,row:number,out:Float64Array){
  const p=span.progress,angle=b.aperture*p-b.back
  const root=b.stock-boundary*b.sheet
  const depth=layerDepth(b,span,boundary),clearance=depth-root,arc=arcLength(b,angle,depth)
  // Sample by material distance, with a dense band at the fold. Equal
  // offsets now use identical stations along the sheet even if their final
  // opening angles differ. Sampling by a fraction of each bend instead
  // caused neighbouring chords to cut across each other near the joint.
  const v={x:0,z:0},body=b.length-arc
  const mass=(span.hi-span.lo)*b.sheet
  const ease=1/(1+2.6*mass/b.length+.26*Math.max(0,span.hi-span.lo-1))
  const swing=Math.sin(Math.PI*clamp01(p-span.lift*liftOffset))*b.aperture/Math.PI
  // Limit the tip deflection on approach to the receiving stack. This
  // keeps the shorter side of a loaded packet from folding through itself.
  const lag=span.drag*ease*b.curl*swing/(1+Math.max(0,angle*span.drag)**2)
  // Restrict the change in angle *between rows* on landscape stock. The
  // centreline can still bend fully without stretching the outer cut.
  const gradient=1.12*b.corner*(.60*Math.abs(lag)+.28*Math.abs(span.lift)*ease)*b.length/b.pageHeight
  const spread=Math.max(1,gradient/.32)
  const reach=clamp01(.5+row*span.grip*.5/spread)
  const twist=.2+1.12*b.corner*reach
  const lift=span.lift*ease*twist
  const base=angle+b.tilt
  const arch=(1-p)*(1-Math.pow(boundary/b.leaves,4))-p*(1-Math.pow(1-boundary/b.leaves,4))
  // Relax the resting camber in flight before applying the corner twist.
  // Limit the absolute rise on wide sheets using the shorter dimension.
  const rise=arch*(b.aperture/Math.PI)*(1.6+1.5*b.curl)*Math.min(1,1.45*b.pageHeight/b.length)*(1-smooth(Math.sin(Math.PI*p)*1.9))
  const dense=b.hinge
  let last=0
  for(let j=0;j<COLUMNS;j++){
    const s=j<=HINGE_STEPS?dense*j/HINGE_STEPS:dense+stations[j-HINGE_STEPS]*(b.length-dense)
    if(!j)hingePoint(b,angle,root,0,v)
    else if(s<=arc){
      hingePoint(b,angle,depth,s/arc,v)
      if(s<b.hinge*.12&&clearance){
        const restore=clearance*(1-smooth(s/(b.hinge*.12)))
        v.x+=restore*b.sin
        v.z-=restore*b.cos
      }
    }
    else{
      if(last<arc)hingePoint(b,angle,depth,1,v)
      const ds=s-Math.max(last,arc)
      const t=(s-arc-ds*.5)/body
      // Slope of t²(1-t)⁴. The crown sits a third of the way along the
      // free sheet, with a flat tangent at the hinge and the fore-edge.
      const bow=rise*t*(1-t)**3*(2-6*t)
      const bend=lag*((.25+.8*twist)*smooth((t-.20)/.72)-
        (.94-.38*twist)*Math.sin(Math.PI*t))+
        lift*smooth((t-.45)/.55)+Math.asin(bow)
      const dir=base+bend
      v.x+=ds*Math.cos(dir);v.z+=ds*Math.sin(dir)
    }
    out[j*3]=v.x;out[j*3+1]=v.z;out[j*3+2]=s/b.length
    last=s
  }
  return out
}
