import type * as T from 'three'
import {boardPoint,smooth,type Section} from '../../core/bound/section'

const distance=150,worldHeight=28.5
export const tableZ=-36

export function alignCamera(camera:T.PerspectiveCamera,width:number,height:number){
  camera.position.set(0,0,tableZ+distance)
  camera.rotation.set(0,0,0)
  camera.near=4
  camera.far=450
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
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
  const edge=(x:number,z:number)=>{
    for(const y of [-b.height/2,b.height/2]){
      const px=x*r[0]+y*r[4]+z*r[8]
      const py=x*r[1]+y*r[5]+z*r[9]
      const pz=(x*r[2]+y*r[6]+z*r[10])/lens
      left=Math.min(left,px-side*pz)
      right=Math.max(right,px+side*pz)
      bottom=Math.min(bottom,py-below*pz)
      top=Math.max(top,py+above*pz)
    }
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
  const scale=distance/lens*Math.min(2*side/(right-left),(above+below)/(top-bottom))
  return {scale,x:-(left+right)*scale/2,y:(above-below)*distance/(2*lens)-(bottom+top)*scale/2}
}
