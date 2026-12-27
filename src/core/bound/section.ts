import {boundLeaves} from '../binding'
import type {BookConfig} from '../schema'

export const clamp01=(n:number)=>Math.min(1,Math.max(0,n))
export const smooth=(n:number)=>{const t=clamp01(n);return t*t*(3-2*t)}

// Once picked up, the hand keeps the same lever arm and load even
// through braking, cancelling or catching the other face mid-flight.
export type Pressure={u:number,load:number,roll?:number,compression?:number,edgeOn?:number}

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
  pressure?:Pressure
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

// Section inputs are immutable snapshots. Check the two moving axes
// first. The remaining arc lengths, depths and slopes derive from these
// dimensions and the material settings.
export function sameSection(a:Section|undefined,b:Section){
  return a?.back===b.back&&a.opening===b.opening&&a.width===b.width&&a.height===b.height&&
    a.hinge===b.hinge&&a.halfCore===b.halfCore&&a.board===b.board&&a.leaves===b.leaves&&
    a.length===b.length&&a.pageHeight===b.pageHeight&&a.curl===b.curl&&a.corner===b.corner
}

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

// A finger pushing inwards on the near edge first bows a flexible sheet
// against the stack. Keep the hinge and both material lengths unchanged.
// Measure curvature on the mid-surface and offset each printed face from
// it, so the inside of a tight bend travels a shorter arc.
function pressedSheet(b:Section,span:Span,boundary:number,row:number,angle:number,
  arc:number,lag:number,spread:number,lift:number){
  const {pressure,progress:p,drag}=span
  if(!drag||!pressure||span.hi-span.lo!==1)return
  const turn=clamp01(p-span.lift*liftOffset)
  const d=drag>0?turn:1-turn
  // Only a thin sheet pushed near the free edge can roll tightly. Hold
  // that bow past the midpoint, then unwind it before touching down.
  const gauge=b.sheet/b.length
  const roll=pressure.roll?pressure.roll*smooth((pressure.u-.64)/.20)*(1-smooth((gauge-.0035)/.0035)):0
  // Only the free end of a thin leaf on a shallow core can stay close
  // to the stack during a grazing pull. Release the extra curvature
  // before the leading bend turns back towards the receiving stack.
  const press=pressure.compression?pressure.compression*roll*smooth((pressure.u-.73)/.10)*
    (1-smooth((b.halfCore/b.length-.015)/.02)):0
  const active=smooth(d/.04)*(1-smooth((d-.42-roll*.16)/(.42-roll*.08)))
  const load=pressure.load*smooth(b.curl/.69)*(1-smooth((gauge-.006)/.021))
  const weight=active*load
  if(!weight)return

  const offset=(span.lo+span.hi-2*boundary)*b.sheet*.5
  const body=b.length-arc,hinge=arc+angle*offset
  // The fold is tied to the free length of the material beyond the
  // hinge. Broaden it on thicker stock to keep both cuts facing out.
  const reach=Math.max(.32+11*b.sheet/b.length,(b.length*pressure.u-hinge)/(b.length-hinge))
  // At mid-turn the receiving stack can still be rounding the spine.
  // Ease into the opposite bend over at least half the core thickness,
  // even when the finger shortens the free lever on a very thick book.
  const ramp=Math.max(.12+.12*roll*smooth((d-.44)/.15),b.halfCore/(reach*(b.length-hinge)))
  // The shortening of the projected sheet is quadratic in the angle.
  // Blend the first bending mode into an open arc as the edge rises.
  const unfurl=smooth((d-.18)/.26)
  const sine=Math.sin(Math.PI*d)
  const pinch=press?press*(1-smooth((d-.505)/.115)):0
  const extra=pinch?pinch*(.22+.07*smooth((d-.35)/.17)):0
  const bendAngle=extra+1.3+.12*smooth((d-.15)/.25)+roll*(.32+.12*smooth((d-.4)/.15))
  const amplitude=drag*active*bendAngle*Math.sqrt(load*sine)
  // A shorter lever leaves a longer overhang. Let that tail rise sooner
  // and reduce differential lag so the far corner clears the stack too.
  const lagWeight=(1-.25*roll*smooth((d-.18)/.2))*weight
  const preload=press?press*weight*drag*.08*(1-smooth((d-.185)/.21))*sine:0
  const delay=preload+lagWeight*drag*b.aperture*d*(1-smooth((d-.12)/.43))*Math.min(.75,reach)*smooth(reach/.65)
  const twist=(1-.8*roll)*.2*span.grip*(row-span.grip)*b.corner/spread*lag*unfurl*reach**3
  const mid=(span.lo+span.hi)/(2*b.leaves)
  const crown=camber(b,p,mid)
  // Match the two resting cambers before a sharp fold can invert the
  // cut edge. The residual layer-specific camber decays as (1-weight)^3.
  const align=weight*(1-weight)*(2-weight)
  // Let the crest travel towards the fore-edge as the leaf tips over.
  // Keeping it fixed here can pull the contact back towards the reader.
  const grazing=(pressure.edgeOn??0)*press*load
  const frequency=1.16-(.34*roll+.07*grazing)*smooth((d-.43)/.27)
  // Support the overhanging tip until the crease opens. Then flatten
  // both slopes towards the horizontal. Staying below half a radian
  // keeps the angular map monotone even at the steepest part.
  const tip=pinch*weight*drag*.52*sine
  const flatten=press?weight*press*.49*smooth((d-.36)/.185):0
  // Near a side view, carry the low bend past the spine, then let
  // the fore-edge unwind smoothly. Two small angular corrections keep
  // their derivatives positive. A single larger one can reverse a slope.
  const settle=grazing?grazing*.48*
    smooth((d-.43)/.30)*(1-smooth((d-.56)/.36)):0
  const curve=(t:number)=>{
    const x=clamp01(t/reach),root=smooth(x/ramp)
    const wave=unfurl<1?Math.sin(2*Math.PI*x)*(1-unfurl):0
    const bow=unfurl?wave+Math.cos(Math.PI*Math.min(1,frequency*x))*root*unfurl:wave
    const slope=(tip?tip*smooth((t-.72)/.235):0)+amplitude*bow-delay*root+weight*((crown?crownSlope(crown,t):0)+
      (lift?lift*smooth((t-.45)/.55):0)+(twist?twist*smooth((t-.1)/.85):0))
    if(!flatten)return slope
    const low=slope-flatten*root*Math.sin(2*(angle+b.tilt+slope))
    return settle?low-settle*root*Math.sin(2*(angle+b.tilt+low)):low
  }
  return (t:number,bend:number,slope:number)=>{
    const rest=bend*(1-weight)+(align?align*(crownSlope(crown,t)-slope):0)
    // First-order inversion of the parallel arc length. Include the
    // difference in hinge length when moving to the neutral coordinate.
    const distance=offset*(angle*t+curve(t)+rest)
    return rest+curve(t+distance/body)
  }
}

function camber(b:Section,p:number,layer:number){
  const arch=(1-p)*(1-Math.pow(layer,4))-p*(1-Math.pow(1-layer,4))
  return arch*(b.aperture/Math.PI)*(1.6+1.5*b.curl)*Math.min(1,1.45*b.pageHeight/b.length)*(1-smooth(Math.sin(Math.PI*p)*1.9))
}

function crownSlope(rise:number,t:number){
  const w=1-t
  return Math.asin(rise*t*(w*w*w)*(2-6*t))
}

// Three packed values per station: x, z and the unrolled material U.
// The same samples are consumed by visible faces, edge walls, raycasts
// and the renderer's depth pass. Only the requested interval needs valid
// output. The hinge has a closed form, so we can start directly at the
// first requested station inside it. The free sheet still needs every
// integration step from the hinge through the last requested point.
export function traceSheet(b:Section,span:Span,boundary:number,row:number,out:Float64Array,
  columns=COLUMNS,firstNeeded=0){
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
  // Relax the resting camber in flight before applying the corner twist.
  // Limit the absolute rise on wide sheets using the shorter dimension.
  const rise=camber(b,p,boundary/b.leaves)
  const pressed=span.pressure&&pressedSheet(b,span,boundary,row,angle,arc,lag,spread,lift)
  const dense=b.hinge
  let last=0
  for(let j=Math.min(firstNeeded,HINGE_STEPS);j<columns;j++){
    const s=j<=HINGE_STEPS?dense*j/HINGE_STEPS:dense+stations[j-HINGE_STEPS]*(b.length-dense)
    if(!j)hingePoint(b,angle,root,0,v)
    else if(s<=arc){
      // The first strip of paper stays bound, roughly half a millimetre
      // along the spine tangent. Rejoin the arc with equal steps between
      // the end of that strip and the fourth station. Keep the same paper
      // coordinates and the small normal clearance between inner faces.
      if(j<4){
        const strip=dense/HINGE_STEPS
        const x=strip*b.cos-depth*b.sin,z=strip*b.sin+depth*b.cos
        if(j===1){v.x=x;v.z=z}
        else{
          hingePoint(b,angle,depth,4*strip/arc,v)
          v.x=x+(v.x-x)*(j-1)/3
          v.z=z+(v.z-z)*(j-1)/3
        }
      }else hingePoint(b,angle,depth,s/arc,v)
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
      const slope=rise?crownSlope(rise,t):0
      const bend=lag*((.25+.8*twist)*smooth((t-.20)/.72)-
        (.94-.38*twist)*Math.sin(Math.PI*t))+
        lift*smooth((t-.45)/.55)+slope
      const dir=base+(pressed?pressed(t,bend,slope):bend)
      v.x+=ds*Math.cos(dir);v.z+=ds*Math.sin(dir)
    }
    out[j*3]=v.x;out[j*3+1]=v.z;out[j*3+2]=s/b.length
    last=s
  }
  return out
}
