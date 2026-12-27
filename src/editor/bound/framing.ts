import type * as T from 'three'
import {boardPoint,smooth,type Section} from '../../core/bound/section'

const distance=150,worldHeight=28.5
export const tableZ=-36

export function placeBook(pivot:T.Object3D,fit:{scale:number,x:number,y:number},pose:{zoom:number,panX:number,panY:number}){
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

// Solve the four perspective frustum inequalities for scale and translation
// together. A fixed envelope for the upright sheet prevents zooming back and
// forth on every page turn. The user may still zoom/pan out of this frame.
export function fitBook(b:Section,extents:Viewport,matrix:T.Matrix4,reading:boolean,surfaces:ArrayLike<number>[]=[]){
  const {side,above,below,height}=extents
  const lens=distance*height/worldHeight
  const r=matrix.elements
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity,depth=0
  // Both height endpoints are affine in the transformed Y coordinate.
  // Their support values are constant across all XZ samples in this pose.
  const half=b.height/2,dy=r[6]/lens
  const leftPad=half*Math.abs(r[4]-side*dy),rightPad=half*Math.abs(r[4]+side*dy)
  const lowerPad=half*Math.abs(r[5]-below*dy),upperPad=half*Math.abs(r[5]+above*dy)
  const edge=(x:number,z:number)=>{
    const px=x*r[0]+z*r[8],py=x*r[1]+z*r[9],pz=(x*r[2]+z*r[10])/lens
    left=Math.min(left,px-side*pz-leftPad)
    right=Math.max(right,px+side*pz+rightPad)
    bottom=Math.min(bottom,py-below*pz-lowerPad)
    top=Math.max(top,py+above*pz+upperPad)
    depth=Math.max(depth,Math.abs(pz))
  }
  const p={x:0,z:0}
  for(const front of [false,true]){
    const depth=(front?1:-1)*(b.halfCore+b.board)
    for(const u of [-b.board*.64,0,b.hinge*.5,b.hinge,b.width]){
      boardPoint(b,front,u,depth,p)
      edge(p.x,p.z)
    }
  }
  // During partial openings the lagging paper packet can project past
  // both boards. Include the actual section, including its leading corner.
  for(const pos of surfaces){
    for(let k=0;k<pos.length;k+=3)edge(pos[k],pos[k+2])
  }
  const reserve=smooth((b.aperture/Math.PI-.47)/.53)
  if(reading&&reserve>0){
    edge(0,(b.width+b.halfCore)*reserve)
  }
  // Tall books viewed straight down their spine can fill only a sliver
  // of an ultrawide viewport. Keep even that pose in front of the lens.
  const scale=distance/lens*Math.min(2*side/(right-left),(above+below)/(top-bottom),
    .68/(depth+half*Math.abs(dy)))
  return {scale,x:-(left+right)*scale/2,y:(above-below)*distance/(2*lens)-(bottom+top)*scale/2}
}
