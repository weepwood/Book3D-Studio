/// <reference types="vite/client" />
import {describe,expect,it} from 'vitest'
import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {defaults,type BookConfig} from '../src/core/schema'
import {LeafMotion} from '../src/core/bound/motion'
import {grabPath} from '../src/core/bound/grab'
import {makeJacket} from '../src/core/bound/jacket'
import {blockRows,blockSlot,makeBlock} from '../src/core/bound/block'
import {bindingSection,arcLength,COLUMNS,HINGE_STEPS,hingePoint,layerDepth,traceSheet,type Section,type Span} from '../src/core/bound/section'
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

// Two-row stacks share the sewn line with the thirteen-row moving leaf.
// Check *every* final Float32 root after the length constraints, including
// vertices between the endpoints of the neighbouring stack's long edge.
function checkRoots(b:Section,spans:Span[],i:number,position:Float32Array,rows:number){
  const {lo,hi}=spans[i]
  if(lo!==(i?spans[i-1].hi:0)||hi<=lo||(i===spans.length-1&&hi!==b.leaves))
    throw Error('Gap or overlap in material at span '+i)
  for(let side=0;side<2;side++){
    const layer=side?hi:lo
    const depth=b.stock-layer*b.sheet
    const x=Math.fround(-depth*b.sin),z=Math.fround(depth*b.cos)
    for(let row=0;row<rows;row++){
      const j=3*COLUMNS*(side*rows+row)
      const y=Math.fround((row/(rows-1)-.5)*b.pageHeight)
      if(position[j]!==x||position[j+2]!==z||!(Math.abs(position[j+1]-y)<1e-6))
        throw Error('Unsewn layer '+layer+' at row '+row+' of '+rows)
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
    checkRoots(section,spans,i,block.position,rows)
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
  it('traces only the material prefix through the finger without changing its stations',()=>{
    const m=new LeafMotion(defaults.pageCount,3,180)
    m.grab(1,.75)
    grabPath(defaults,m,.62,(x,_y,z)=>15*x+12*z,180)
    const trace=new Float64Array(3*COLUMNS),partial=trace.slice()
    let stations:Float64Array|undefined
    for(const p of [.001,.04,.29,.41,.68,.999]){
      m.scrub(p,0)
      const b=bindingSection(defaults,1,m.split),span=m.spans(0)[1]
      for(const face of [span.lo,span.hi]){
        traceSheet(b,span,face,.7,trace)
        const uv=trace.filter((_,i)=>i%3===2)
        if(stations)expect(uv).toEqual(stations)
        stations=uv
        for(const end of [2,HINGE_STEPS-1,HINGE_STEPS+1,HINGE_STEPS+2,31,COLUMNS]){
          traceSheet(b,span,face,.7,partial.fill(NaN),end)
          expect(partial.subarray(0,3*end)).toEqual(trace.subarray(0,3*end))
          expect(partial.subarray(3*end).every(Number.isNaN)).toBe(true)
          traceSheet(b,span,face,.7,partial.fill(NaN),end,end-2)
          expect(partial.subarray(3*(end-2),3*end)).toEqual(trace.subarray(3*(end-2),3*end))
        }
        traceSheet(b,span,face,-1,partial)
        traceSheet(b,span,face,.7,partial,COLUMNS,HINGE_STEPS)
        expect(partial).toEqual(trace)
      }
    }
  })
  it('holds the first strip against its neighbours without stretching the sheet on a short book',()=>{
    const c={...defaults,width:250,height:120,pageCount:2,thickness:8,boardThickness:3,
      pageInset:3,pageCurl:1,pageCorner:1,coverFlex:1}
    for(const dir of [1,-1])for(const fraction of [.001,.32,.54,.63,.78,.999]){
      const m=new LeafMotion(2,dir>0?0:1,180)
      m.grab(dir,-1)
      m.scrub(dir>0?fraction:1-fraction,0)
      const b=bindingSection(c,1,m.split),spans=m.spans(0)
      const strip=b.hinge/HINGE_STEPS
      const face=(span:Span,side:number)=>{
        const path=traceSheet(b,span,side,-1,new Float64Array(COLUMNS*3))
        const last=4*3
        for(let i=3;i<=last;i+=3){
          const length=Math.hypot(path[i]-path[i-3],path[i+1]-path[i-2])
          expect(Math.abs(length/strip-1)).toBeLessThan(.001)
        }
        // Outside the bonded strip the circular arc and material U are unchanged.
        const a=span.progress*b.aperture-b.back,d=layerDepth(b,span,side)
        const p={x:0,z:0}
        hingePoint(b,a,d,4*strip/arcLength(b,a,d),p)
        expect(path[last]).toBeCloseTo(p.x,12)
        expect(path[last+1]).toBeCloseTo(p.z,12)
        expect(path[last+2]).toBeCloseTo(4*strip/b.length,12)
        return path
      }
      for(let i=1;i<spans.length;i++){
        const left=face(spans[i-1],spans[i-1].hi),right=face(spans[i],spans[i].lo)
        expect(left.subarray(0,2)).toEqual(right.subarray(0,2))
        const gap=Math.hypot(left[3]-right[3],left[4]-right[4])
        expect(gap).toBeGreaterThan(0)
        expect(gap).toBeLessThan(.00005)
      }
    }
  })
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
  it('catches a displaced middle root even when the two seam endpoints match',()=>{
    const m=new LeafMotion(12,3,180)
    m.sync(12,4,180,.85)
    m.turn!.p=.5
    const b=bindingSection({...defaults,pageCount:12},1,m.split)
    const spans=m.spans(0),rows=blockRows[1],block=makeBlock(rows)
    block.update(b,spans[1])
    checkRoots(b,spans,1,block.position,rows)
    const middle=3*COLUMNS*Math.floor(rows/2)
    block.position[middle]+=.001
    expect(()=>checkRoots(b,spans,1,block.position,rows)).toThrow('Unsewn layer')
  })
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
  it('keeps a compressed leaf off the stack and its two cut edges facing out',()=>{
    // Early prototypes folded a thin cut back on itself at lift-off or
    // pressed the overhanging tip into the stack after a deeper pull.
    const base={...defaults,width:250,height:270,pageCount:40,pageInset:3,coverFlex:1,pageCurl:1,pageCorner:1}
    for(const [width,thickness,boardThickness,start,u,load,d] of [
      [250,40,2,0,.63,.967,.085],
      [250,8,3,19,1,.761,.065],
      [150,60,3,19,.43,.82,.2],
      [250,40,2,0,.66,1,.38],
      [150,25,2,0,.72,1,.395],
      [153,36.7,2.35,1,.47,1,.39]
    ]){
      const c={...base,width,thickness,boardThickness}
      for(const dir of [1,-1]){
        const m=new LeafMotion(c.pageCount,dir>0?start:20-start,180)
        expect(m.grab(dir,-1)).toBe(true)
        m.turn!.pressure={u,load}
        m.scrub(dir>0?d:1-d,0)
        inspect(c,m)
      }
    }
  },20000)
  it('clears the receiving stack while it is still curving around a wide hinge',()=>{
    const c={...defaults,width:250,height:270,pageCount:40,pageInset:3,coverFlex:1,
      thickness:80,boardThickness:2,pageCurl:1,pageCorner:1}
    for(const dir of [1,-1])for(const [start,u,d] of [[10,.63,.52],[10,.5,.52],[12,.59,.54]]){
      const m=new LeafMotion(c.pageCount,dir>0?start:20-start,180)
      expect(m.grab(dir,-1)).toBe(true)
      grabPath(c,m,u,(x,_y,z)=>20*x+dir*15*z,180)
      m.scrub(dir>0?d:1-d,0)
      inspect(c,m)
    }
  },20000)
  it('supports the rolled tip and keeps a low crease clear of both stacks',()=>{
    const c={...defaults,width:250,height:120,pageCount:40,thickness:8,boardThickness:3,
      pageInset:3,coverFlex:1,pageCurl:1,pageCorner:1,autoThickness:false}
    for(const dir of [1,-1])for(const [start,u,grip,d] of [[0,.83,1,.39],[19,.85,-1,.60]]){
      const m=new LeafMotion(40,dir>0?start:20-start,180)
      expect(m.grab(dir,grip)).toBe(true)
      grabPath(c,m,u,(x,_y,z)=>20*x+dir*42*z,180)
      expect(m.turn!.pressure?.compression).toBe(1)
      m.scrub(dir>0?d:1-d,0)
      inspect(c,m)
    }
  },20000)
  it('holds the lifted sheet and restores its complete mesh on a round trip',()=>{
    for(const dir of [1,-1])for(const hand of [1,-1]){
      const c={...defaults,width:90,height:120,thickness:80,pageCount:40,pageCorner:1,pageCurl:1}
      const motion=new LeafMotion(c.pageCount,10,180)
      const paper=makeBlock(blockRows[1])
      const shape=()=>{
        const spans=motion.spans(0)
        expect(spans).toHaveLength(3)
        paper.update(bindingSection(c,1,motion.split),spans[1])
        return paper.position.slice()
      }
      motion.hint(dir,hand,.18)
      motion.tick(.06,.85)
      const lifted=shape()
      motion.holdCorner(dir,hand*.96)
      expect(motion.busy).toBe(false)
      motion.tick(.6,.85)
      expect(shape()).toEqual(lifted)
      expect(motion.grab(dir,hand*.96)).toBe(true)
      const start=+(dir<0)
      const path=[start,start+dir*.16,start+dir*.6,start+dir*.16,start]
      const shapes=path.map(t=>{
        motion.scrub(t,0)
        motion.tick(.8,.85)
        expect(motion.busy).toBe(false)
        return shape()
      })
      expect(shapes[0]).toEqual(lifted)
      expect(shapes[1]).not.toEqual(lifted)
      expect(shapes[3]).toEqual(shapes[1])
      expect(shapes[4]).toEqual(lifted)
      expect(motion.release(true,.85,true)).toBe(10)
      expect(motion.spans(0)).toHaveLength(2)
    }
  })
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
  it('crowns the exposed faces near the gutter and returns both edges to the board plane',()=>{
    const motion=new LeafMotion(defaults.pageCount,3,180)
    const b=bindingSection(defaults,1,motion.split)
    for(const span of motion.spans(defaults.pageCoupling)){
      const edge=span.progress?span.hi:span.lo
      const angle=b.aperture*span.progress-b.back,base=angle+b.tilt
      const depth=layerDepth(b,span,edge),arc=arcLength(b,angle,depth)
      const origin={x:0,z:0}
      hingePoint(b,angle,depth,1,origin)
      const trace=traceSheet(b,span,edge,0,new Float64Array(COLUMNS*3))
      let peak=0,at=0,rise=0
      for(let i=0;i<trace.length;i+=3){
        const s=trace[i+2]*b.length
        if(s<arc)continue
        rise=((trace[i+1]-origin.z)*Math.cos(base)-(trace[i]-origin.x)*Math.sin(base))*(span.progress?-1:1)
        if(rise>peak){peak=rise;at=(s-arc)/(b.length-arc)}
      }
      expect(peak).toBeGreaterThan(.5)
      expect(peak).toBeLessThan(1.1)
      expect(at).toBeGreaterThan(.25)
      expect(at).toBeLessThan(.4)
      expect(Math.abs(rise)).toBeLessThan(.01)
    }
  })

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


function contactRun(c:BookConfig){
  let frames=0,pairs=0
  return {
    verify(m:LeafMotion){
      try{pairs+=inspect(c,m);frames++}
      catch(error){
        console.error({frame:frames,split:m.split,opening:m.opening,spans:m.spans(c.pageCoupling)})
        throw error
      }
    },
    report(){console.log({frames,interMeshCandidates:pairs})}
  }
}

// npm run test:binding adds the slower bidirectional sweep. The same
// deformation buffers and winding are used for visible and shadow passes.
if(import.meta.env.MODE==='sweep'){
  describe('binding contact sweep',()=>{
    for(const sample of samples){
      const c={...defaults,cornerRadius:4,pageCurl:1,pageCorner:1,pageCoupling:0,...sample}
      const n=Math.ceil(c.pageCount/2)
      it('sweeps '+[c.width,c.height,c.thickness,c.pageCount].join('/'),async()=>{
        const {verify,report}=contactRun(c)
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
        report()
      },90000)
    }
  })
}

// Reproduce the same near-contact, reversal and partial-opening poses on
// every run. Keep this longer scan separate from the pull-request smoke job.
if(import.meta.env.MODE==='stress'){
  // Before the two printed faces separate by a visible amount, Float32
  // rounding dominates the gap next to the sewn edge. Test both ends of
  // the cover sweep and of single-sheet and packet turns in both directions.
  for(const sample of samples){
    const c={...defaults,cornerRadius:4,pageCurl:1,pageCorner:1,pageCoupling:0,...sample}
    const n=Math.ceil(c.pageCount/2)
    it('scans lift-off and landing for '+[c.width,c.height,c.thickness,c.pageCount].join('/'),async()=>{
      const {verify,report}=contactRun(c)
      for(const delta of [1e-9,1e-7,5e-6,1e-4,1e-3,.005]){
        await new Promise(resolve=>setTimeout(resolve,0))
        for(const p of [delta,1-delta]){
          const m=new LeafMotion(c.pageCount,Math.floor(n*.64),180)
          m.opening=p
          verify(m)
        }
        for(const end of new Set([1,n]))for(const dir of [-1,1]){
          const m=new LeafMotion(c.pageCount,dir<0?end:0,180)
          m.sync(c.pageCount,dir<0?0:end,180,.85)
          m.turn!.grip=dir
          for(const p of [delta,1-delta]){
            m.turn!.p=p
            verify(m)
          }
        }
      }
      report()
    },90000)
    // Exercise the actual motion controller. Assigning progress directly
    // misses the residual corner lift on a quick grab and the braking
    // curve between cancelling, catching the sheet and releasing again.
    it('checks a lifted corner through regrip and closing for '+[c.width,c.height,c.thickness,c.pageCount].join('/'),async()=>{
      const {verify,report}=contactRun(c)
      const duration=.6
      for(const dir of [1,-1])for(const grip of [-1,1]){
        await new Promise(resolve=>setTimeout(resolve,0))
        const start=dir>0?0:n,end=start+dir
        const m=new LeafMotion(c.pageCount,start,180)
        m.hint(dir,grip,.18)
        m.tick(.4,duration)
        verify(m)
        m.holdCorner(dir,grip)
        expect(m.grab(dir,grip)).toBe(true)
        const scrub=(p:number)=>m.scrub(dir===1?p:1-p,4*dir)
        const advance=(dt:number,slow=false)=>{m.stepFrame(dt,duration,slow);verify(m)}
        for(const p of [.00001,.04,.16,.28,.32,.72,.91,.24,0,.91]){
          scrub(p)
          advance(1/120)
        }
        expect(m.release(true,duration)).toBe(start)
        for(let i=0;i<6;i++)advance(1/30)
        expect(m.pause()).toBe(true)
        verify(m)
        expect(m.grab(-dir,-grip)).toBe(true)
        scrub(.4)
        verify(m)
        expect(m.release(false,duration)).toBe(end)
        for(let i=0;i<2;i++)advance(.04)
        m.sync(c.pageCount,dir===1?n:0,180,duration)
        advance(.05)
        m.sync(c.pageCount,start,0,duration)
        for(let i=0;m.busy&&i<48;i++){
          if(i%12===0)await new Promise(resolve=>setTimeout(resolve,0))
          advance(i%3===0?.19:.04,true)
        }
        expect(m).toMatchObject({opening:0,settled:start,target:start,busy:false})
      }
      report()
    },90000)
  }
  for(const sample of [
    {pageCount:2,thickness:8.03},
    {pageCount:12,thickness:8.83},
    {pageCount:40,width:250,height:120,thickness:8,boardThickness:3},
    {pageCount:40,width:90,height:320,thickness:8,boardThickness:3},
    {pageCount:40,width:250,height:320,thickness:25,boardThickness:2},
    {pageCount:40,width:250,height:270,thickness:40,boardThickness:2},
    {pageCount:40,width:250,height:270,thickness:80,boardThickness:2},
    {pageCount:40,width:150,height:270,thickness:60,boardThickness:3}
  ]){
    const c={...defaults,...sample,pageCurl:1,pageCorner:1,coverFlex:1,pageInset:3}
    const n=Math.ceil(c.pageCount/2)
    it('sweeps an oblique pickup on '+[c.width,c.height,c.thickness,c.pageCount].join('/'),async()=>{
      const {verify,report}=contactRun(c)
      const pickups=[
        [.216,-1,0,.75,n-1],[.63,1,0,.75,0],[.84,-1,.18,.75,n-1],
        [.63,-1,0,.75,Math.floor(n/2)],[.84,-1,.18,1.5,0],[.90,1,0,1.5,n-1]
      ]
      // A thick core or stiff stock cannot form a low, tight crease.
      const b=bindingSection(c,1,1)
      if(b.halfCore/b.length<.035&&b.sheet/b.length<.007)
        pickups.push([.83,1,0,2.1,0],[.85,-1,.18,2.1,n-1],[.84,-1,.18,4.2,0])
      for(const dir of [1,-1])for(const [u,hand,lift,ratio,start] of pickups){
        const m=new LeafMotion(c.pageCount,dir>0?start:n-start,180)
        if(lift){m.hint(dir,hand,lift);m.tick(.6,.85)}
        m.grab(dir,hand)
        grabPath(c,m,u,(x,_y,z)=>20*(x+dir*ratio*z),180)
        expect(m.turn!.pressure?.u).toBe(u)
        if(ratio>1)expect(m.turn!.pressure?.roll).toBe(1)
        if(ratio>2)expect(m.turn!.pressure?.compression).toBe(1)
        if(ratio>3)expect(m.turn!.pressure?.edgeOn).toBe(1)
        for(const d of [.001,.034,.04,.065,.085,.12,.2,.28,.38,.39,.46,.5,.52,.55,.61,.63,.72,.82]){
          m.scrub(dir>0?d:1-d,0)
          verify(m)
        }
        await new Promise(resolve=>setTimeout(resolve,0))
      }
      report()
    },180000)
  }
  let seed=7632
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const pick=<T>(...items:T[])=>items[Math.floor(random()*items.length)]
  const range=(a:number,b:number)=>pick(a,b,a+(b-a)*random())
  const generate=()=>{
    const c:BookConfig={
      ...defaults,width:range(90,250),height:range(120,320),thickness:range(8,80),
      boardThickness:range(.8,3),pageCount:pick(2,3,7,12,39,40),pageInset:range(1,4),
      pageCurl:range(0,1),pageCorner:range(0,1),coverFlex:range(0,1),
      pageCoupling:range(0,1),cornerRadius:range(0,4),spineStyle:pick('rounded','square') as BookConfig['spineStyle']
    }
    const n=Math.ceil(c.pageCount/2),dir=pick(-1,1)
    const start=Math.floor(n*random())+(dir<0?1:0)
    const end=dir===1?pick(start+1,n):pick(start-1,0)
    const m=new LeafMotion(c.pageCount,start,180)
    const mode=pick('mixed','turn','near','angle','hover','leave','hoverReversed','hoverClose','interrupt')
    const hand=range(-1,1)
    if(mode.startsWith('hover')||mode==='leave'){
      m.hint(dir,hand,.18*random())
      m.tick(.4,.85)
      if(mode==='leave'){m.hint(0,0,0);m.tick(.09,.85)}
      if(mode==='hoverReversed'){
        m.sync(c.pageCount,Math.min(n,Math.max(0,start-dir)),180,.85)
        m.tick(random()*.06,.85)
      }
      if(mode==='hoverClose'){m.sync(c.pageCount,start,0,.85);m.tick(random()*.2,.85)}
    }else if(mode==='angle'){
      m.opening=pick(.0003,.01,random(),.99,.9999)
    }else{
      m.sync(c.pageCount,end,180,.85)
      m.turn!.grip=hand
      m.turn!.p=mode==='near'?pick(.000003,.00002,.0001,.0005,.99998,.9999,.9997):random()
      if(mode==='mixed')m.opening=random()
      if(mode==='interrupt'){m.sync(c.pageCount,end,0,.85);m.tick(.48*random(),.85)}
    }
    return {c,m,mode}
  }
  const poses=Array.from({length:1800},generate)
  for(let start=0;start<poses.length;start+=50){
    it('scans binding stress poses '+start+'–'+(start+49),async()=>{
      let pairs=0
      for(let i=start;i<start+50;i++){
        if(i%5===0)await new Promise(resolve=>setTimeout(resolve,0))
        const {c,m,mode}=poses[i]
        try{pairs+=inspect(c,m)}
        catch(error){console.error({i,mode,c,m});throw error}
      }
      console.log({start,interMeshCandidates:pairs})
    },90000)
  }
  it('keeps both cut edges wound and material roots sewn across 100,000 poses',async()=>{
    seed=92467
    const blocks=blockRows.map(n=>makeBlock(n))
    let edgeTriangles=0,rootVertices=0
    for(let i=0;i<100000;i++){
      if(i%1000===0)await new Promise(resolve=>setTimeout(resolve,0))
      const {c,m,mode}=generate()
      const b=bindingSection(c,m.opening,m.split)
      const spans=m.spans(c.pageCoupling)
      for(let j=0;j<spans.length;j++){
        const slot=blockSlot(j,spans.length)
        const block=blocks[slot]
        block.update(b,spans[j])
        try{
          edgeOrientation(block,blockRows[slot])
          checkRoots(b,spans,j,block.position,blockRows[slot])
        }
        catch(error){console.error({i,j,mode,c,m});throw error}
        edgeTriangles+=4*(COLUMNS-1)
        rootVertices+=2*blockRows[slot]
      }
    }
    console.log({poses:100000,edgeTriangles,rootVertices})
  },180000)
}
