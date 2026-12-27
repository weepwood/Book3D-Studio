/// <reference types="vite/client" />
import {describe,expect,it} from 'vitest'
import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {defaults,type BookConfig} from '../src/core/schema'
import {LeafMotion} from '../src/core/bound/motion'
import {makeJacket} from '../src/core/bound/jacket'
import {blockRows,blockSlot,makeBlock} from '../src/core/bound/block'
import {bindingSection,arcLength,COLUMNS,layerDepth,traceSheet} from '../src/core/bound/section'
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

// Adjacent triangles share vertices, so the non-adjacent BVH probe skips
// them. Verify winding at both cut edges separately, including the first
// triangle after the dense band in the hinge.
function edgeOrientation(block:ReturnType<typeof makeBlock>,rows:number){
  const {position:p,index,faceIndices}=block
  for(const side of [0,1]){
    const start=2*faceIndices+side*6*(COLUMNS+rows-2)
    for(let i=start;i<start+6*(COLUMNS-1);i+=3){
      const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
      const y=(p[b+2]-p[a+2])*(p[c]-p[a])-(p[b]-p[a])*(p[c+2]-p[a+2])
      if(!((side?y:-y)>0))throw Error('Folded cut edge at '+(i/3))
    }
  }
}

function inspect(c:BookConfig,motion:LeafMotion){
  const section=bindingSection(c,motion.opening,motion.split)
  const jacket=makeJacket()
  jacket.update(section,c)
  const meshes=[{name:'jacket',geometry:geometry(jacket),active:false}]
  motion.spans(c.pageCoupling).forEach((span,i,spans)=>{
    const rows=blockRows[blockSlot(i,spans.length)]
    const block=makeBlock(rows)
    block.update(section,span)
    edgeOrientation(block,rows)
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
            const arc=arcLength(b,span.progress*b.aperture-b.back,layerDepth(b,span,side))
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
  it('constrains row and column lengths on wide, highly twisted sheets',()=>{
    const c={...defaults,width:250,height:120,pageCurl:1,pageCorner:1,pageCount:40}
    const rows=13,block=makeBlock(rows)
    const p=block.position
    const length=(offset:number,step:number,n:number)=>{
      let sum=0
      for(let i=1;i<n;i++){
        const k=offset+step*i
        sum+=Math.hypot(p[k]-p[k-step],p[k+1]-p[k+1-step],p[k+2]-p[k+2-step])
      }
      return sum
    }
    let worstRow=0,worstCol=0
    for(const dir of [1,-1]){
      const m=new LeafMotion(40,dir===1?0:1,180)
      m.grab(dir,dir)
      for(let step=1;step<50;step++){
        m.scrub(step/50,dir)
        const b=bindingSection(c,1,m.split)
        block.update(b,m.spans(.45)[1])
        for(const offset of [0,rows*COLUMNS*3]){
          for(let j=0;j<COLUMNS;j++){
            const vertical=length(offset+j*3,3*COLUMNS,rows)
            worstCol=Math.max(worstCol,Math.abs(vertical/b.pageHeight-1))
          }
          for(let j=0;j<rows;j++){
            const horizontal=length(offset+j*3*COLUMNS,3,COLUMNS)
            worstRow=Math.max(worstRow,Math.abs(horizontal/b.length-1))
          }
        }
      }
    }
    expect(worstCol).toBeLessThan(.00001)
    expect(worstRow).toBeLessThan(.001)
  })
  it('checks a partial opening with a thick held packet',()=>{
    inspect({...defaults,pageCount:40,thickness:80,width:90,boardThickness:.8,pageInset:4,pageCoupling:0},new LeafMotion(40,10,119))
  },20000)
  it('keeps the common root sewn and the internal faces apart at lift-off and landing',()=>{
    const c={...defaults,pageCount:40,width:90,height:120,thickness:80,boardThickness:.8,
      pageCurl:1,pageCorner:1,pageCoupling:0,spineStyle:'square' as const}
    const m=new LeafMotion(40,12,180)
    m.sync(40,0,180,.85)
    for(const p of [.000003,.99998]){
      m.turn!.p=p
      const b=bindingSection(c,1,m.split),spans=m.spans(0)
      for(let i=1;i<spans.length;i++){
        const point=(j:number)=>Array.from(traceSheet(b,spans[j],spans[i].lo,1,new Float64Array(3*COLUMNS)).slice(0,2))
        expect(point(i-1)).toEqual(point(i))
      }
      inspect(c,m)
    }
    inspect(c,new LeafMotion(40,15,.054))
  },20000)
  it('lowers the opposite corner before taking the requested sheet',()=>{
    const c={...defaults,width:90,height:120,thickness:80,pageInset:1,pageCurl:1,pageCorner:1}
    for(const side of [1,-1]){
      const m=new LeafMotion(12,4,180)
      m.hint(side,1,.12);m.tick(.4,.85)
      const lifted=m.spans(.45)
      m.sync(12,4-side,180,.85)
      expect(m.spans(.45)).toEqual(lifted)
      for(const dt of [.003,.05,.02]){
        m.tick(dt,.85)
        inspect(c,m)
      }
    }
  },20000)
  it('keeps the cut-edge winding at the hinge on thin landscape stock',()=>{
    const block=makeBlock(13)
    for(const count of [12,40])for(const size of [8,9.45,12])for(const board of [.8,2.49,3]){
      const c={...defaults,width:250,height:120,pageCount:count,pageInset:1,thickness:size,
        boardThickness:board,coverFlex:1,pageCorner:1,pageCurl:1}
      for(const dir of [-1,1])for(const i of [1,3,Math.ceil(count/4)]){
        const m=new LeafMotion(count,i,180)
        for(const lift of [.001,.0232,.08,.18]){
          m.hint(dir,1,lift);m.tick(.5,.85)
          block.update(bindingSection(c,1,m.split),m.spans(0)[1])
          edgeOrientation(block,13)
        }
      }
    }
  })
})


// npm run test:binding adds the slower bidirectional sweep. The same
// deformation buffers and winding are used for visible and shadow passes.
if(import.meta.env.MODE==='sweep'){
  describe('binding contact sweep',()=>{
    for(const sample of samples){
      const c={...defaults,cornerRadius:4,pageCurl:1,pageCorner:1,pageCoupling:0,...sample}
      const n=Math.ceil(c.pageCount/2)
      it('sweeps '+[c.width,c.height,c.thickness,c.pageCount].join('/'),async()=>{
        let total=0,frames=0
        const verify=(m:LeafMotion)=>{
          try{total+=inspect(c,m);frames++}
          catch(error){
            console.error({frame:frames,split:m.split,opening:m.opening,spans:m.spans(c.pageCoupling)})
            throw error
          }
        }
        for(const start of new Set([0,Math.floor(n/2),n])){
          // Let the test process report progress during expensive BVH scans.
          await new Promise(resolve=>setTimeout(resolve,0))
          for(const angle of [0,45,90,135,180])verify(new LeafMotion(c.pageCount,start,angle))
          if(start===n)continue
          for(const end of new Set([start+1,n]))for(const direction of [1,-1]){
            await new Promise(resolve=>setTimeout(resolve,0))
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
