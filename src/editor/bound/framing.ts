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
// together. A fixed envelope for the upright sheet prevents zooming back and
// forth on every page turn. The user may still zoom/pan out of this frame.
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
  // Keep the exact closed and reading compositions. Use a wider blend
  // across the spine than vertically, where the book moves much less.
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
  // During partial openings the lagging paper packet can project past
  // both boards. Include the actual section, including its leading corner.
  for(const pos of surfaces){
    for(let k=0;k<pos.length;k+=3)edge(frame,pos[k],pos[k+2])
  }
  if(reading){
    const upright=bounds()
    const reserve=smooth((b.aperture/Math.PI-.47)/.53)
    edge(upright,0,(b.width+b.halfCore)*reserve)
    merge(upright,radius*.1,radius*.14)
  }
  // Tall books viewed straight down their spine can fill only a sliver
  // of an ultrawide viewport. Keep even that pose in front of the lens.
  const {left,right,top,bottom}=frame
  const span=envelope((right-left)/(2*side),(top-bottom)/(above+below),radius*.4/height)
  const scale=distance/lens/Math.max(span,(depth+half*Math.abs(dy))/.68)
  return {scale,x:-(left+right)*scale/2,y:(above-below)*distance/(2*lens)-(bottom+top)*scale/2}
}
