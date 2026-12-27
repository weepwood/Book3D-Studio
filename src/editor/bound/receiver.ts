import type * as T from 'three'
import {boardPoint,type Section} from '../../core/bound/section'

// Only the ground plane gets a soft contact term. In object coordinates
// the distance to either board is the distance to its segment in section
// plus any overhang beyond the head or tail. Use the real shadow map for
// the moving silhouette and for self-shadowing on the paper.
const contact=`
varying vec3 vBookLocal;
uniform vec4 uFrontBoard, uBackBoard;
uniform float uHalfHeight,uScale;
float distanceSquaredToBoard(vec4 segment) {
  vec2 p = vBookLocal.xz - segment.xy;
  vec2 d = segment.zw;
  vec2 gap = p - d * clamp(dot(p,d) / dot(d,d), 0., 1.);
  return dot(gap,gap);
}
float contactShadow(float coverage) {
  float d = min(distanceSquaredToBoard(uFrontBoard),distanceSquaredToBoard(uBackBoard));
  float end = max(0.,abs(vBookLocal.y) - uHalfHeight);
  float height = sqrt(d + end*end) * uScale;
  float soft = exp2(-height*.8);
  return soft*soft*1.55 + coverage*(.13 + soft*.55);
}
`

export function installReceiver(floor:T.Mesh<T.BufferGeometry,T.ShadowMaterial>,pivot:T.Group){
  const inverse=pivot.matrix.clone()
  const front=new Float32Array(4),back=new Float32Array(4)
  const scale={value:1},halfHeight={value:0}
  const material=floor.material
  material.onBeforeCompile=shader=>{
    // A different Three.js shader layout can retain its stock shadow.
    if(!shader.vertexShader.includes('#include <project_vertex>')||
       !shader.fragmentShader.includes('getShadowMask()'))return
    Object.assign(shader.uniforms,{
      uBookInverse:{value:inverse},uFrontBoard:{value:front},uBackBoard:{value:back},
      uHalfHeight:halfHeight,uScale:scale
    })
    // Bias the soft component slightly away from the upper-left key.
    shader.vertexShader='uniform mat4 uBookInverse; varying vec3 vBookLocal;\n'+shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n vBookLocal = (uBookInverse * (modelMatrix * vec4(transformed,1.) + vec4(-.21,.32,0.,0.))).xyz;')
    shader.fragmentShader=contact+shader.fragmentShader.replace(
      'getShadowMask()', '(1. - contactShadow(1. - getShadowMask()))')
  }
  const point={x:0,z:0}
  const board=(b:Section,f:boolean,line:Float32Array)=>{
    const z=(f?1:-1)*(b.halfCore+b.board)
    boardPoint(b,f,b.hinge,z,point)
    line[0]=point.x;line[1]=point.z
    boardPoint(b,f,b.width,z,point)
    line[2]=point.x-line[0];line[3]=point.z-line[1]
  }
  return (b:Section)=>{
    inverse.copy(pivot.matrix).invert()
    scale.value=pivot.scale.x
    halfHeight.value=b.height/2
    board(b,true,front);board(b,false,back)
  }
}
