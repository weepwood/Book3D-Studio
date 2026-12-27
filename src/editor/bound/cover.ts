import type * as T from 'three'
import {DynamicDrawUsage} from 'three'
import {makeJacket} from '../../core/bound/jacket'
import type {Section} from '../../core/bound/section'
import type {BookConfig} from '../../core/schema'
import type {Kit} from './runtime'

type Source=T.Mesh<T.BufferGeometry,T.ShaderMaterial>

export function createCover(kit:Kit,model:T.Object3D){
  const {material}=model.getObjectByName('cover_1') as Source
  const lining=new kit.MeshPhongMaterial({color:0xffffff,specular:0x090807})
  const root=new kit.Group()
  const data=makeJacket(kit)
  const geo=new kit.BufferGeometry()
  const position=new kit.BufferAttribute(data.position,3).setUsage(DynamicDrawUsage)
  const uv=new kit.BufferAttribute(data.uv,2)
  geo.setIndex(new kit.BufferAttribute(data.index,1))
  geo.setAttribute('position',position)
  geo.setAttribute('normal',new kit.BufferAttribute(new kit.Float32Array(data.position.length),3).setUsage(DynamicDrawUsage))
  geo.setAttribute('uv',uv)
  geo.addGroup(0,data.clothSize,0)
  geo.addGroup(data.clothSize,data.index.length-data.clothSize,1)
  const mesh=new kit.Mesh(geo,[material,lining])
  mesh.castShadow=mesh.receiveShadow=true
  mesh.name='Studio binding'
  root.add(mesh)
  let layout:BookConfig|undefined
  function apply(b:Section,c:BookConfig){
    data.update(b,c)
    position.needsUpdate=true
    if(!layout||layout.width!==c.width||layout.height!==c.height||layout.pageInset!==c.pageInset||
      layout.boardThickness!==c.boardThickness||layout.cornerRadius!==c.cornerRadius||layout.coverFlex!==c.coverFlex){
      layout=c
      uv.needsUpdate=true
    }
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    lining.color.set(c.paperColor)
    const u=material.uniforms
    if(u.uSpineUvScale)u.uSpineUvScale.value=1
    if(u.bumpScaleBase)u.bumpScaleBase.value=c.finish==='gloss'?.008:c.finish==='matte'?.025:.045
    if(u.foilOpacity)u.foilOpacity.value=c.finish==='gloss'?1.35:.45
    if(u.shininess)u.shininess.value=8.2*(1.68-c.roughness)*(c.finish==='gloss'?3:1)
    if(u.reflectiveness)u.reflectiveness.value=(1-c.roughness)*(c.finish==='gloss'?2:c.finish==='matte'?.45:1.09)
  }
  return {root,apply,dispose(){geo.dispose();lining.dispose()},material}
}
