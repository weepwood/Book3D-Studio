import {DynamicDrawUsage} from 'three/src/constants.js'
import {makeBlock} from '../../core/bound/block'
import {sameSection,type Section,type Span} from '../../core/bound/section'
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
  const index=new kit.BufferAttribute(data.index,1).setUsage(DynamicDrawUsage)
  geometry.setIndex(index)
  geometry.addGroup(0,data.faceIndices,0)
  geometry.addGroup(data.faceIndices,data.faceIndices,1)
  geometry.addGroup(2*data.faceIndices,data.index.length-2*data.faceIndices,2)
  const material=()=>new kit.MeshPhongMaterial({vertexColors:true,shininess:8,specular:0x11100e})
  const mats=[material(),material(),material()]
  const mesh=new kit.Mesh(geometry,mats)
  mesh.name='Studio paper'
  mesh.castShadow=mesh.receiveShadow=true
  let section:Section|undefined
  const deform=(b:Section,span:Span)=>{
    const last=mesh.userData.span as Span|undefined
    if(sameSection(section,b)&&last&&last.lo===span.lo&&last.hi===span.hi&&
      last.progress===span.progress&&last.drag===span.drag&&last.grip===span.grip&&
      last.lift===span.lift&&last.pressure===span.pressure)return
    const layoutChanged=data.update(b,span)
    // The two printed faces never change topology. Upload the small
    // perimeter only when a cut changes its triangulation. Keep a single
    // pending range if the mesh has not reached the renderer yet.
    if(data.cutChanged){
      const start=2*data.faceIndices
      if(!index.updateRanges.length)index.addUpdateRange(start,index.count-start)
      index.needsUpdate=true
    }
    pos.needsUpdate=true
    if(layoutChanged)uv.needsUpdate=color.needsUpdate=true
    writeNormals(data.position,data.index,normals)
    normal.needsUpdate=true
    geometry.computeBoundingSphere()
    section=b
  }
  const apply=(b:Section,span:Span,cache:Pick<PageCache,'face'|'edges'>)=>{
    deform(b,span)
    mesh.userData.span=span
    // A decoded replacement can arrive without any change in pose.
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
