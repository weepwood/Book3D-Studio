import {expect,it} from 'vitest'
import {BufferAttribute,BufferGeometry} from 'three'
import {defaults} from '../src/core/schema'
import {bindingSection} from '../src/core/bound/section'
import {makeBlock,blockRows} from '../src/core/bound/block'
import {makeJacket} from '../src/core/bound/jacket'
import {writeNormals} from '../src/editor/bound/normals'

function compareNormals(mesh:{position:Float32Array,index:Uint16Array}){
  const reference=new BufferGeometry()
  reference.setAttribute('position',new BufferAttribute(mesh.position,3))
  reference.setIndex(new BufferAttribute(mesh.index,1))
  const result=new Float32Array(mesh.position.length)
  return ()=>{
    reference.computeVertexNormals()
    const expected=reference.attributes.normal.array
    writeNormals(mesh.position,mesh.index,result)
    let worst=0
    for(let i=0;i<result.length;i++)worst=Math.max(worst,Math.abs(expected[i]-result[i]))
    expect(worst).toBeLessThan(1e-6)
  }
}

it('matches Three area-weighted normals after a live re-triangulation',()=>{
  const jacket=makeJacket(),leaf=makeBlock(blockRows[1])
  const coverCheck=compareNormals(jacket),leafCheck=compareNormals(leaf)
  for(const thickness of [8,60]){
    const c={...defaults,pageCount:40,width:250,height:120,thickness,pageCorner:1,pageCurl:1}
    for(const progress of [0,.07,.41,.5,.75,.998,1]){
      const section=bindingSection(c,1,4+progress*5)
      jacket.update(section,c)
      leaf.update(section,{lo:4,hi:9,progress,drag:1,grip:-1,lift:0})
      coverCheck()
      leafCheck()
    }
  }
})

it('clears stale normals even when a triangle collapses',()=>{
  const normal=new Float32Array(9).fill(1)
  writeNormals(new Float32Array(9),new Uint16Array([0,1,2]),normal)
  expect(normal.every(n=>n===0)).toBe(true)
})
