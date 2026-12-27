import type * as T from 'three'
import {boardPoint,smooth,type Section} from '../../core/bound/section'
import type {BookConfig} from '../../core/schema'

const distance=150,worldHeight=28.5
export const tableZ=-36

// Ease from the standing cover to a slightly inclined reading surface.
// Explicit view presets keep their own axes all the way through the turn.
export function orientBook(rotation:T.Euler,c:Pick<BookConfig,'pitch'|'yaw'>,opening:number,
  pose?:{x:number,y:number},fixed?:[number,number]){
  const f=smooth(opening),rad=Math.PI/180
  return rotation.set((fixed?.[0]??(c.pitch+4-29*f)*rad)+(pose?.x??0),
    (fixed?.[1]??(c.yaw+58-30*f)*rad)+(pose?.y??0),fixed?0:(1-f)*3*rad,'YXZ')
}

// The nearer surface of a thick book needs less translation per CSS pixel.
export function panUnit(height:number,z=tableZ){
  return worldHeight/Math.max(1,height)*(distance+tableZ-z)/distance
}

type ScreenPoint={x:number,y:number}
type Lens={zoom:number,panX:number,panY:number}
export function zoomView(pose:Lens,factor:number,screen:{innerWidth:number,innerHeight:number},
   anchor?:{before:ScreenPoint,after:ScreenPoint,unit:number}){
  // Without an explicit anchor, leave the object under the optical axis
  // in place. Use the effective lens ratio even at either zoom limit.
  const zoom=Math.max(.4,Math.min(4,pose.zoom*factor)),ratio=zoom/pose.zoom
  pose.zoom=zoom
  pose.panX*=ratio
  pose.panY*=ratio
  if(!anchor)return
  const {before,after,unit}=anchor
  const dx=before.x-screen.innerWidth/2,dy=before.y-screen.innerHeight/2
  pose.panX+=(after.x-before.x+dx*(1-ratio))*unit
  pose.panY-=(after.y-before.y+dy*(1-ratio))*unit
}

export function placeBook(pivot:T.Object3D,fit:{scale:number,x:number,y:number},pose:Lens){
  // Optical zoom does not change thickness, depth precision, shadow-map
  // coverage or clipping. Keep pan measured in screen-space units.
  pivot.scale.setScalar(fit.scale)
  pivot.position.set(fit.x+pose.panX/pose.zoom,fit.y+pose.panY/pose.zoom,tableZ)
}

export function alignCamera(camera:T.PerspectiveCamera,width:number,height:number,zoom=1){
  camera.position.set(0,0,tableZ+distance)
  camera.rotation.set(0,0,0)
  camera.near=24
  camera.far=450
  camera.zoom=zoom
  camera.fov=Math.atan(worldHeight/(2*distance))*360/Math.PI
  camera.aspect=width/height
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

export function measureViewport(host:Window){
  const width=Math.max(1,host.innerWidth),height=Math.max(1,host.innerHeight)
  const frame=host.frameElement
  const viewport=frame?.closest('.viewport')
  const frameTop=frame?.getBoundingClientRect().top??0
  const top=(viewport?.querySelector('.viewport-top')?.getBoundingClientRect().bottom??frameTop+48)-frameTop
  const bottom=(viewport?.querySelector('.viewport-bottom')?.getBoundingClientRect().top??frameTop+height-88)-frameTop
  const gap=Math.min(22,height*.025)
  return {width,height,above:height/2-Math.min(height*.22,top+gap),below:Math.max(height*.75,bottom-gap)-height/2,
    side:width/2-Math.min(27,width*.05)}
}
type Viewport=ReturnType<typeof measureViewport>

// The balance of the spine changes as a leaf crosses, especially on a
// thick book. Predict the same framing at each grip sample without
// mutating the live camera or building a second set of meshes.
export function gripProjection(view:Viewport,rotation:T.Matrix4,reading:boolean,pose:Lens){
  const lens=distance*view.height/worldHeight
  const r=rotation.elements
  return (x:number,y:number,z:number,b:Section)=>{
    const fit=fitBook(b,view,rotation,reading)
    const horizontal=r[0]*x+r[4]*y+r[8]*z
    const depth=r[2]*x+r[6]*y+r[10]*z
    return lens*(pose.panX+pose.zoom*(fit.x+fit.scale*horizontal))/(distance-fit.scale*depth)
  }
}

// Above both arguments, tangent to max at the ends of the blend. When
// two bounds exchange roles (e.g. the front board crosses the spine)
// framing can start moving early without ever clipping the book.
function envelope(a:number,b:number,radius:number){
  const d=radius-Math.abs(a-b)
  return Math.max(a,b)+(d>0?d*d/(4*radius):0)
}
const bounds=()=>({left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity})
type Bounds=ReturnType<typeof bounds>

// Solve the four perspective frustum inequalities for scale and translation
// together. User zoom and pan are applied after this automatic composition.
export function fitBook(b:Section,extents:Viewport,matrix:T.Matrix4,reading:boolean,surfaces:ArrayLike<number>[]=[]){
  const {side,above,below,height}=extents
  const lens=distance*height/worldHeight
  const r=matrix.elements
  const frame=bounds()
  let depth=0
  const merge=(other:Bounds,x:number,y:number)=>{
    frame.left=-envelope(-frame.left,-other.left,x)
    frame.right=envelope(frame.right,other.right,x)
    frame.bottom=-envelope(-frame.bottom,-other.bottom,y)
    frame.top=envelope(frame.top,other.top,y)
  }
  // Both height endpoints are affine in the transformed Y coordinate.
  // Their support values are constant across all XZ samples in this pose.
  const half=b.height/2,dy=r[6]/lens
  const leftPad=half*Math.abs(r[4]-side*dy),rightPad=half*Math.abs(r[4]+side*dy)
  const lowerPad=half*Math.abs(r[5]-below*dy),upperPad=half*Math.abs(r[5]+above*dy)
  const edge=(box:Bounds,x:number,z:number)=>{
    const px=x*r[0]+z*r[8],py=x*r[1]+z*r[9],pz=(x*r[2]+z*r[10])/lens
    box.left=Math.min(box.left,px-side*pz-leftPad)
    box.right=Math.max(box.right,px+side*pz+rightPad)
    box.bottom=Math.min(box.bottom,py-below*pz-lowerPad)
    box.top=Math.max(box.top,py+above*pz+upperPad)
    depth=Math.max(depth,Math.abs(pz))
  }
  // Use a wider blend across the spine than vertically, where the book
  // moves much less. The radius vanishes at the two endpoints.
  const radius=4*b.opening*(1-b.opening)*b.width
  const p={x:0,z:0},spine=bounds(),frontEdge=bounds()
  for(const front of [false,true]){
    const d=(front?1:-1)*(b.halfCore+b.board)
    for(const u of [-b.board*.64,0,b.hinge*.5,b.hinge]){
      boardPoint(b,front,u,d,p)
      edge(spine,p.x,p.z)
    }
    boardPoint(b,front,b.width,d,p)
    edge(front?frontEdge:frame,p.x,p.z)
  }
  merge(frontEdge,radius/3,radius*.1)
  merge(spine,radius*.75,radius*.1)
  if(reading){
    const upright=bounds()
    const reserve=smooth((b.aperture/Math.PI-.47)/.53)
    edge(upright,0,(b.width+b.halfCore)*reserve)
    merge(upright,radius*.1,radius*.14)
  }
  // The boards set the preferred centre. A lifted corner must fit on
  // screen, but should not pull the camera along with it.
  const cx=(frame.left+frame.right)*.5,cy=(frame.bottom+frame.top)*.5
  for(const pos of surfaces){
    for(let k=0;k<pos.length;k+=3)edge(frame,pos[k],pos[k+2])
  }
  // Tall books viewed straight down their spine can fill only a sliver
  // of an ultrawide viewport. Keep even that pose in front of the lens.
  const unit=distance/lens,clip=(depth+half*Math.abs(dy))/.68
  const span=({left,right,top,bottom}:Bounds)=>
    envelope((right-left)/(2*side),(top-bottom)/(above+below),radius*.4/height)
  const current=unit/Math.max(span(frame),clip)
  const midY=(above-below)*unit*.5
  const x=-(frame.left+frame.right)*current/2,y=midY-(frame.bottom+frame.top)*current/2
  const weight=smooth((b.opening-.4)/.6)
  if(!weight)return {scale:current,x,y}

  // Project a semicircle of one paper length around the sewn edge onto
  // each frustum plane. Include the range of roots across the binding
  // and both height endpoints. The real surfaces above still guard any
  // point behind the semicircle, including a lagging stack during opening.
  const sweep=(a:number,h:number,z:number,bound:number)=>{
    const reach=b.length*Math.hypot(a,Math.max(0,z))
    const roots=b.stock*Math.abs(z*b.cos-a*b.sin)
    return envelope(bound,reach+roots+Math.abs(h)*half,radius*.3)
  }
  const w=side/lens,t=above/lens,d=below/lens
  const left=-sweep(-r[0]+w*r[2],-r[4]+w*r[6],-r[8]+w*r[10],-frame.left)
  const right=sweep(r[0]+w*r[2],r[4]+w*r[6],r[8]+w*r[10],frame.right)
  const top=sweep(r[1]+t*r[2],r[5]+t*r[6],r[9]+t*r[10],frame.top)
  const bottom=-sweep(-r[1]+d*r[2],-r[5]+d*r[6],-r[9]+d*r[10],-frame.bottom)

  // Allow at most 14% of the usable width/height off centre in the open
  // view. A wide book seen from its edge would otherwise hug the toolbar.
  const centered=Math.max((right-cx)/side,(cx-left)/side,2*(top-cy)/(above+below),2*(cy-bottom)/(above+below))
  const scale=unit/Math.max(envelope(span({left,right,top,bottom}),centered/1.28,radius*.5/height),clip)
  const offset=(target:number,lo:number,hi:number)=>{
    const blend=Math.min(radius*.45*scale,(hi-lo)*.5)
    return envelope(lo,-envelope(-hi,-target,blend),blend)
  }
  const ax=offset(-cx*scale,-side*unit-left*scale,side*unit-right*scale)
  const ay=offset(midY-cy*scale,-below*unit-bottom*scale,above*unit-top*scale)
  // Both fits satisfy the same linear constraints. Blending their final
  // transforms preserves clearance as the cover opens or reverses.
  return {scale:current+(scale-current)*weight,x:x+(ax-x)*weight,y:y+(ay-y)*weight}
}
