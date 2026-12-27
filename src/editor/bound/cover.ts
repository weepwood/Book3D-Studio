import type * as T from 'three'
import {DynamicDrawUsage} from 'three/src/constants.js'
import {makeJacket} from '../../core/bound/jacket'
import {sameSection,type Section} from '../../core/bound/section'
import type {BookConfig} from '../../core/schema'
import type {Kit} from './runtime'
import {writeNormals} from './normals'

type Source=T.Mesh<T.BufferGeometry,T.ShaderMaterial>

export function createCover(kit:Kit,model:T.Object3D){
  const {material}=model.getObjectByName('cover_1') as Source
  // The original diffuse base bakes the source model's hinge shadows
  // and tiny trim details into its atlas. Those marks do not line up
  // with an adjustable jacket. Keep the weave bump and artwork, with
  // a neutral overlay base. All shading now follows the live surface.
  const tile=document.createElement('canvas')
  tile.width=tile.height=2
  const ctx=tile.getContext('2d')!
  ctx.fillStyle='#808080'
  ctx.fillRect(0,0,2,2)
  const neutral=new kit.CanvasTexture(tile)
  material.uniforms.diffuseMapBase.value=neutral
  const lining=new kit.MeshPhongMaterial({color:0xffffff,specular:0x090807})
  const root=new kit.Group()
  const data=makeJacket(kit)
  const geo=new kit.BufferGeometry()
  const position=new kit.BufferAttribute(data.position,3).setUsage(DynamicDrawUsage)
  const uv=new kit.BufferAttribute(data.uv,2)
  geo.setIndex(new kit.BufferAttribute(data.index,1))
  geo.setAttribute('position',position)
  const normals=new kit.Float32Array(data.position.length)
  const normal=new kit.BufferAttribute(normals,3).setUsage(DynamicDrawUsage)
  geo.setAttribute('normal',normal)
  geo.setAttribute('uv',uv)
  geo.addGroup(0,data.clothSize,0)
  geo.addGroup(data.clothSize,data.index.length-data.clothSize,1)
  const mesh=new kit.Mesh(geo,[material,lining])
  mesh.castShadow=mesh.receiveShadow=true
  mesh.name='Studio binding'
  root.add(mesh)
  let section:Section|undefined,corner:number,spine:BookConfig['spineStyle']
  function apply(b:Section,c:BookConfig){
    // A hovering corner changes the sheet, while the cover and the
    // balance of the spine stay put. Never cache the artwork or lighting.
    if(!sameSection(section,b)||spine!==c.spineStyle||corner!==c.cornerRadius){
      data.update(b,c)
      position.needsUpdate=true
      if(!section||section.width!==b.width||section.height!==b.height||section.length!==b.length||
        section.board!==b.board||section.hinge!==b.hinge||corner!==c.cornerRadius)uv.needsUpdate=true
      writeNormals(data.position,data.index,normals)
      normal.needsUpdate=true
      geo.computeBoundingSphere()
      section=b
      corner=c.cornerRadius
      spine=c.spineStyle
    }
    lining.color.set(c.paperColor)
    const u=material.uniforms
    if(u.uSpineUvScale)u.uSpineUvScale.value=1
    if(u.bumpScaleBase)u.bumpScaleBase.value=c.finish==='gloss'?.008:c.finish==='matte'?.025:.045
    if(u.foilOpacity)u.foilOpacity.value=c.finish==='gloss'?.16:c.finish==='cloth'?.1:.018
    if(u.shininess)u.shininess.value=8.2*(1.68-c.roughness)*(c.finish==='gloss'?4:1)
    if(u.reflectiveness)u.reflectiveness.value=(1-c.roughness)*(c.finish==='gloss'?.17:c.finish==='matte'?.035:.34)
  }
  return {root,apply,dispose(){geo.dispose();lining.dispose();neutral.dispose()},material}
}
