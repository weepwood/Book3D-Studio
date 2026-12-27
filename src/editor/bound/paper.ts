import {DynamicDrawUsage} from 'three/src/constants.js'
import {makeBlock} from '../../core/bound/block'
import type {Section,Span} from '../../core/bound/section'
import type {Kit} from './runtime'
import {writeNormals} from './normals'
import type {PageCache} from './textures'

export function paperMesh(kit:Kit,rows:number){
  const data=makeBlock(rows,kit)
  const geometry=new kit.BufferGeometry()
  const pos=new kit.BufferAttribute(data.position,3).setUsage(DynamicDrawUsage)
  const uv=new kit.BufferAttribute(data.uv,2)
  const color=new kit.BufferAttribute(data.color,3)
  geometry.setAttribute('position',pos)
  const normals=new kit.Float32Array(data.position.length)
  const normal=new kit.BufferAttribute(normals,3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('normal',normal)
  geometry.setAttribute('uv',uv)
  geometry.setAttribute('color',color)
  geometry.setIndex(new kit.BufferAttribute(data.index,1).setUsage(DynamicDrawUsage))
  geometry.addGroup(0,data.faceIndices,0)
  geometry.addGroup(data.faceIndices,data.faceIndices,1)
  geometry.addGroup(2*data.faceIndices,data.index.length-2*data.faceIndices,2)
  const material=()=>new kit.MeshPhongMaterial({vertexColors:true,shininess:8,specular:0x11100e})
  const mats=[material(),material(),material()]
  const mesh=new kit.Mesh(geometry,mats)
  mesh.name='Studio paper'
  mesh.castShadow=mesh.receiveShadow=true
  const apply=(b:Section,span:Span,cache:PageCache)=>{
    mesh.userData.span=span
    const layoutChanged=data.update(b,span)
    geometry.index!.needsUpdate=true
    pos.needsUpdate=true
    if(layoutChanged)uv.needsUpdate=color.needsUpdate=true
    writeNormals(data.position,data.index,normals)
    normal.needsUpdate=true
    geometry.computeBoundingSphere()
    mats[0].map=cache.face(span.lo*2-2)
    mats[1].map=cache.face(span.hi*2-3)
    mats[2].map=cache.edges()
    mesh.visible=true
  }
  const dispose=()=>{
    geometry.dispose()
    mats.forEach(m=>m.dispose())
  }
  return {mesh,apply,dispose}
}
