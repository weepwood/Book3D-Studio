import {expect,it} from 'vitest'
import * as T from 'three'
import {defaults} from '../src/core/schema'
import {bindingSection,sameSection,type Span} from '../src/core/bound/section'
import {blockRows,makeBlock} from '../src/core/bound/block'
import {paperMesh} from '../src/editor/bound/paper'

const kit={...T,Uint16Array,Float32Array}
const paint=()=>new T.CanvasTexture({width:1,height:1} as HTMLCanvasElement)
const prints=(texture=paint())=>({face:()=>texture,edges:()=>texture})
const sheet:Span={lo:4,hi:5,progress:.3,grip:-1,lift:0,drag:1}

it('invalidates the binding independently of changes to the printed material',()=>{
  const b=bindingSection(defaults,1,4)
  const reason=(patch:Partial<typeof defaults>)=>sameSection(b,bindingSection({...defaults,...patch},1,4))
  expect(reason({paperColor:'#e5dfc6',title:'Reprint',light:2})).toBe(true)
  for(const patch of [
    {width:152},{height:214},{thickness:15},{boardThickness:2},{pageCount:40},
    {pageInset:4},{pageCorner:.4},{pageCurl:1},{coverFlex:.9}
  ])expect(reason(patch),JSON.stringify(patch)).toBe(false)
  expect(sameSection(b,bindingSection(defaults,.8,4))).toBe(false)
  expect(sameSection(b,bindingSection(defaults,1,4.1))).toBe(false)
})

it('reuses a stationary mesh while still changing its artwork and grain',()=>{
  const paper=paperMesh(kit,blockRows[1])
  const {geometry,material}=paper.mesh
  const versions=()=>[geometry.index!.version,...Object.values(geometry.attributes).map(a=>(a as T.BufferAttribute).version)]
  paper.apply(bindingSection(defaults,1,4.3),sheet,prints())
  const drawn=versions()
  const image=paint()
  paper.apply(bindingSection({...defaults},1,4.3),{...sheet},prints(image))
  expect(versions()).toEqual(drawn)
  expect(material.every(m=>m.map===image)).toBe(true)
  paper.dispose()
})

it('refreshes positions for shape edits, a different corner, or a change in load',()=>{
  const paper=paperMesh(kit,blockRows[1]),ref=makeBlock(blockRows[1])
  const position=paper.mesh.geometry.attributes.position as T.BufferAttribute
  const textures=prints()
  for(const c of [defaults,{...defaults,width:168},{...defaults,height:172},{...defaults,thickness:40}]){
    const b=bindingSection(c,1,4.3)
    for(const span of [sheet,{...sheet,grip:1},{...sheet,lift:.07},{...sheet,pressure:{u:.74,load:1}}]){
      const previous=position.version
      paper.apply(b,span,textures)
      ref.update(b,span)
      expect(position.version).toBeGreaterThan(previous)
      expect(position.array.every((x,i)=>x===ref.position[i])).toBe(true)
    }
  }
  paper.dispose()
})

it('keeps the two printed index ranges untouched through turns, reversals and skipped draws',()=>{
  const textures=prints()
  for(const rows of [blockRows[0],blockRows[1]]){
    const paper=paperMesh(kit,rows),geometry=paper.mesh.geometry,index=geometry.index!
    const ref=makeBlock(rows),start=2*ref.faceIndices
    const uploaded=new Uint16Array(index.array)
    const c={...defaults,width:90,thickness:80,pageCount:40}
    let updates=0,skips=0
    for(let i=0;i<=100;i++){
      // Alternate moving the hinge and moving just the grip.
      const p=Math.floor(i/2)
      const progress=p<=25?p/25:(50-p)/25
      const b=bindingSection(c,1,4+progress*7)
      const span={...sheet,hi:11,progress,grip:i%2?1:-1}
      const before=index.array.slice(),version=index.version
      paper.apply(b,span,textures)
      ref.update(b,span)
      const changed=before.some((v,j)=>v!==ref.index[j])
      expect(index.version>version).toBe(changed)
      expect(index.updateRanges.length).toBeLessThanOrEqual(1)
      if(changed)updates++
      else skips++
      if(i%4===0){
        for(const range of index.updateRanges){
          expect(range.start).toBeGreaterThanOrEqual(start)
          uploaded.set(index.array.subarray(range.start,range.start+range.count),range.start)
        }
        index.clearUpdateRanges()
        expect(uploaded.every((v,j)=>v===ref.index[j])).toBe(true)
      }
    }
    expect(updates).toBeGreaterThan(0)
    expect(skips).toBeGreaterThan(0)
    paper.dispose()
  }
})
