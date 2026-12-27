/// <reference types="vite/client" />
import {describe,expect,it} from 'vitest'
import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {defaults,type BookConfig} from '../src/core/schema'
import {LeafMotion} from '../src/core/bound/motion'
import {makeJacket} from '../src/core/bound/jacket'
import {makeBlock} from '../src/core/bound/block'
import {bindingSection,arcLength,COLUMNS,traceSheet} from '../src/core/bound/section'
import {scanMeshContacts} from '../src/core/meshContacts'
import {containmentProbe,selfContactProbe,weldedTopology} from '../src/core/solidContacts'

const samples:Partial<BookConfig>[]=[
  {pageCount:2,thickness:8.03},
  {pageCount:3,width:250,height:120,thickness:8,boardThickness:3,pageInset:1},
  {pageCount:12},
  {pageCount:40,thickness:60,spineStyle:'square'},
  {pageCount:40,width:90,height:320,thickness:80,boardThickness:.8,pageInset:4},
  {pageCount:40,width:90,height:120,thickness:80,boardThickness:3,pageInset:1,spineStyle:'square'}
]

function geometry({index,position}:{index:Uint16Array,position:Float32Array}){
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(position,3))
  geo.setIndex(new T.BufferAttribute(index,1))
  geo.computeBoundingBox()
  return geo
}

function inspect(c:BookConfig,motion:LeafMotion){
  const section=bindingSection(c,motion.opening,motion.split)
  const jacket=makeJacket()
  jacket.update(section,c)
  const meshes=[{name:'jacket',geometry:geometry(jacket),active:false}]
  motion.spans(c.pageCoupling).forEach((span,i)=>{
    const block=makeBlock(span.grip?13:2)
    block.update(section,span)
    meshes.push({name:'paper '+i,geometry:geometry(block),active:true})
  })
  const parts=meshes.map(mesh=>{
    const geometry=mesh.geometry
    const topology=weldedTopology(geometry)
    expect(topology.closed,mesh.name).toBe(true)
    const tree=new MeshBVH(geometry,{indirect:true}) as MeshBVH & {resolveTriangleIndex:(i:number)=>number}
    const self=selfContactProbe(geometry,tree,100000)
    expect(self,mesh.name).toMatchObject({complete:true,penetration:0,coplanar:0})
    return {...mesh,tree}
  })
  const result=scanMeshContacts(parts)
  expect(result.pairs.length).toBeGreaterThan(0)
  if(!motion.opening){
    // A closed book with positive clearance may have *no* overlapping BVH
    // leaves. In that case verify the physical gap and full containment.
    const [shell,block]=parts
    const closest=shell.tree.closestPointToGeometry(block.geometry,new T.Matrix4())
    expect(closest?.distance).toBeGreaterThan(0)
    const probe=containmentProbe(shell.geometry,shell.tree,block.geometry,10000)
    expect(probe).toMatchObject({status:'outside',complete:true,inside:0})
  }else expect(result.tested).toBeGreaterThan(0)
  expect(result.counts,JSON.stringify(result.examples.slice(0,2))).toMatchObject({penetration:0,coplanar:0})
  return result.tested
}

describe('embedded binding solids',()=>{
  for(const sample of samples){
    const c={...defaults,cornerRadius:4,pageCurl:1,pageCorner:1,pageCoupling:0,...sample}
    const n=Math.ceil(c.pageCount/2)
    const label=c.width+' × '+c.height+' × '+c.thickness+' mm, '+c.pageCount+' pages'
    it('keeps all material coordinates ordered and both sides of the sheet inextensible for '+label,()=>{
      let maxLoss=0,minRun=Infinity
      const path=new Float64Array(3*COLUMNS)
      for(const start of new Set([0,Math.floor(n/2),n-1]))for(const end of new Set([start+1,n])){
        const m=new LeafMotion(c.pageCount,start,180)
        m.sync(c.pageCount,end,180,.85)
        for(let i=0;i<=50;i++){
          m.turn!.p=i/50
          const b=bindingSection(c,m.opening,m.split)
          for(const span of m.spans(0))for(const side of [span.lo,span.hi]){
            const arc=arcLength(b,span.progress*b.aperture-b.back,b.stock-side*b.sheet)
            minRun=Math.min(minRun,b.length-arc)
            traceSheet(b,span,side,1,path)
            let total=0
            for(let j=3;j<path.length;j+=3){
              total+=Math.hypot(path[j]-path[j-3],path[j+1]-path[j-2])
              if(!(path[j+2]>path[j-1]))throw Error('Material U reversed')
            }
            maxLoss=Math.max(maxLoss,Math.abs(total-b.length))
          }
        }
      }
      expect(minRun).toBeGreaterThan(0)
      expect(maxLoss).toBeLessThan(.01)
    })
    it('checks actual jacket, page blocks and the folded edge triangles for '+label,()=>{
      const m=new LeafMotion(c.pageCount,0,180)
      m.sync(c.pageCount,1,180,.85)
      m.turn!.p=.5;m.turn!.grip=-1
      inspect(c,m)
    },20000)
  }
  it('checks a partial opening with a thick held packet',()=>{
    inspect({...defaults,pageCount:40,thickness:80,width:90,boardThickness:.8,pageInset:4,pageCoupling:0},new LeafMotion(40,10,119))
  },20000)
})


// npm run test:binding adds the slower bidirectional sweep. The same
// deformation buffers and winding are used for visible and shadow passes.
if(import.meta.env.MODE==='sweep'){
  describe('binding contact sweep',()=>{
    for(const sample of samples){
      const c={...defaults,cornerRadius:4,pageCurl:1,pageCorner:1,pageCoupling:0,...sample}
      const n=Math.ceil(c.pageCount/2)
      it('sweeps '+[c.width,c.height,c.thickness,c.pageCount].join('/'),()=>{
        let total=0,frames=0
        const verify=(m:LeafMotion)=>{
          try{total+=inspect(c,m);frames++}
          catch(error){
            console.error({frame:frames,split:m.split,opening:m.opening,spans:m.spans(c.pageCoupling)})
            throw error
          }
        }
        for(const start of new Set([0,Math.floor(n/2),n])){
          for(const angle of [0,45,90,135,180])verify(new LeafMotion(c.pageCount,start,angle))
          if(start===n)continue
          for(const end of new Set([start+1,n]))for(const direction of [1,-1]){
            const m=new LeafMotion(c.pageCount,direction===1?start:end,180)
            m.sync(c.pageCount,direction===1?end:start,180,.85)
            m.turn!.grip=direction
            for(const p of [.02,.25,.5,.75,.98]){
              m.turn!.p=p
              verify(m)
            }
          }
          const hover=new LeafMotion(c.pageCount,start,180)
          hover.hint(1,.95,.18);hover.tick(.35,.85);verify(hover)
        }
        console.log({frames,interMeshCandidates:total})
      },90000)
    }
  })
}
