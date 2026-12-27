/// <reference types="vite/client" />
import {describe,it,expect} from 'vitest'
import {Euler,Matrix4,Object3D,PerspectiveCamera,Vector3} from 'three'
import {defaults,type BookConfig} from '../src/core/schema'
import {LeafMotion} from '../src/core/bound/motion'
import {grabPath,gripWidth} from '../src/core/bound/grab'
import {bindingSection,COLUMNS,smooth} from '../src/core/bound/section'
import {blockRows,blockSlot,makeBlock} from '../src/core/bound/block'
import {makeJacket} from '../src/core/bound/jacket'
import {alignCamera,fitBook,gripProjection,orientBook,panUnit,placeBook,tableZ,zoomView} from '../src/editor/bound/framing'

const cases:Partial<BookConfig>[]=[
  {},{width:250,height:120,pageCount:40},
  {width:90,height:320,pageCount:40,thickness:80,boardThickness:.8,pageInset:4},
  {width:90,height:120,pageCount:40,thickness:80},
  {pageCount:2,thickness:60},{pageCount:40,thickness:60}
]
const views=[[894,766],[490,766],[390,690],[320,580],[970,425],[1440,860],[590,820]].map(([width,height])=>{
  const camera=new PerspectiveCamera()
  alignCamera(camera,width,height)
  const above=height/2-(width<640?44:52)-12,below=height/2-(height<510?62:90)-12
  return {camera,width,height,above,below,side:width/2-Math.min(27,width*.05)}
})
const divisions=import.meta.env.MODE==='sweep'?40:4
const inspectionAngles=[[0,0],[0,-90],[0,90],[90,0],[-34,42],[33,109],[0,180]].map(([x,y])=>
  new Matrix4().makeRotationFromEuler(new Euler(x*Math.PI/180,y*Math.PI/180,0,'YXZ')))

function inspectionSurfaces(){
  const blocks=blockRows.map(n=>makeBlock(n))
  return (c:BookConfig,motion:LeafMotion)=>{
    const section=bindingSection(c,motion.opening,motion.split)
    const sheets=motion.spans(c.pageCoupling).map((s,i,list)=>{
      const block=blocks[blockSlot(i,list.length)]
      block.update(section,s)
      return block.position
    })
    return {section,sheets}
  }
}

function projectionScan(){
  const jacket=makeJacket(),surfaces=inspectionSurfaces()
  const matrix=new Matrix4(),v=new Vector3()
  let projected=0,worst=-Infinity,maxDepth=0
  const inspect=(c:BookConfig,m:LeafMotion,angles?:Matrix4[])=>{
    const {section,sheets}=surfaces(c,m)
    jacket.update(section,c)
    const pivots=angles??[new Matrix4().makeRotationFromEuler(orientBook(new Euler(),c,m.opening))]
    for(const pivot of pivots)for(const view of views){
      const {width,height,above,below,camera}=view
      const fit=fitBook(section,view,pivot,!angles,sheets)
      matrix.copy(pivot).scale(v.setScalar(fit.scale)).setPosition(fit.x,fit.y,tableZ)
        .premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix)
      for(const points of [jacket.position,...sheets]){
        for(let j=0;j<points.length;j+=3){
          v.fromArray(points,j).applyMatrix4(matrix)
          const x=Math.abs(v.x)*width/2,y=v.y*height/2
          worst=Math.max(worst,x-width/2,y-above-12,-y-below-12)
          maxDepth=Math.max(maxDepth,Math.abs(v.z))
        }
      }
      projected++
    }
  }
  const result=()=>{
    // Distances above are measured to the viewport sides and the actual
    // toolbar edges. Preserve the 12 CSS px cushion, allowing roundoff.
    expect(-worst).toBeGreaterThanOrEqual(12-1e-4)
    expect(maxDepth).toBeLessThan(1)
    return {projected,margin:-worst}
  }
  return {inspect,result}
}

describe('stable inspection views',()=>{
  for(const sample of [
    {width:150,height:220,thickness:8.83,pageCount:12},
    {width:250,height:120,thickness:8,pageCount:3}
  ])it('keeps the spine in place while turning a '+sample.width+' mm sheet',()=>{
    const c={...defaults,...sample,pageCurl:1,pageCorner:1,pageCoupling:0}
    const start=Math.floor(c.pageCount/4)
    const motion=new LeafMotion(c.pageCount,start,180)
    const surfaces=inspectionSurfaces()
    const viewport=views[0],origin=new Vector3()
    const paths=inspectionAngles.map(()=>({x:[] as number[],y:[] as number[],scale:[] as number[]}))
    motion.sync(c.pageCount,start+1,180,c.pageDuration)
    for(let i=0;i<=100;i++){
      motion.turn!.p=smooth(i/100)
      const {section,sheets}=surfaces(c,motion)
      inspectionAngles.forEach((rotation,j)=>{
        const {scale,x,y}=fitBook(section,viewport,rotation,false,sheets)
        origin.set(x,y,tableZ).project(viewport.camera)
        paths[j].x.push(origin.x*viewport.width/2)
        paths[j].y.push(origin.y*viewport.height/2)
        paths[j].scale.push(scale)
      })
    }
    const range=(values:number[])=>Math.max(...values)-Math.min(...values)
    for(const {x,y,scale} of paths){
      expect(range(x)).toBeLessThan(2)
      expect(range(y)).toBeLessThan(2)
      expect(range(scale)/scale[0]).toBeLessThan(.003)
    }
  })

  it('eases the cover into the reserved side view without a framing jump',()=>{
    const c={...defaults,width:250,height:120,thickness:8,pageCount:3,pageCorner:1,pageCurl:1,pageCoupling:0}
    const viewport=views[0],motion=new LeafMotion(c.pageCount,0,0)
    const surfaces=inspectionSurfaces()
    const path:number[]=[]
    for(let i=0;i<=100;i++){
      motion.opening=smooth(i/100)
      const {section,sheets}=surfaces(c,motion)
      const fit=fitBook(section,viewport,inspectionAngles[1],false,sheets)
      path.push(new Vector3(fit.x,fit.y,tableZ).project(viewport.camera).x*viewport.width/2)
    }
    const changes=path.slice(2).map((x,i)=>Math.abs(x-2*path[i+1]+path[i]))
    expect(Math.max(...changes)).toBeLessThan(3)
  })

  if(import.meta.env.MODE==='sweep')it('fits the rendered silhouette from axial and oblique views',async()=>{
    const scan=projectionScan()
    for(const sample of cases){
      await new Promise(resolve=>setTimeout(resolve,0))
      const c={...defaults,...sample,pageCurl:1,pageCorner:1,pageCoupling:0,coverFlex:1,cornerRadius:4}
      const n=Math.ceil(c.pageCount/2)
      const check=(m:LeafMotion)=>scan.inspect(c,m,inspectionAngles)
      for(const angle of [0,45,90,130,165,180])check(new LeafMotion(c.pageCount,Math.floor(n/2),angle))
      for(const dir of [1,-1]){
        const turn=new LeafMotion(c.pageCount,dir===1?0:n,180)
        turn.sync(c.pageCount,dir===1?n:0,180,c.pageDuration)
        turn.turn!.grip=dir
        for(const p of [.025,.25,.5,.75,.975]){turn.turn!.p=p;check(turn)}
      }
    }
    const {projected,margin}=scan.result()
    expect(projected).toBe(cases.length*16*inspectionAngles.length*views.length)
    console.log({inspectionProjections:projected,margin})
  },60000)
})

describe('default camera and toolbar clearance',()=>{
  it('keeps a dragged point on the actual mesh under the horizontal pointer path in both directions',()=>{
    const pivot=new Object3D(),v=new Vector3()
    const blocks=blockRows.map(n=>makeBlock(n))
    orientBook(pivot.rotation,defaults,1)
    const rotation=new Matrix4().makeRotationFromEuler(pivot.rotation)
    const probes=[
      {view:views[0],col:COLUMNS-4},{view:views[0],col:COLUMNS-20},
      {view:views[2],col:COLUMNS-18}
    ]
    for(const {view,col} of probes)for(const sample of [cases[0],cases[1],cases[5]])for(const dir of [-1,1])for(const row of [1,6,11]){
      const project=(x:number,y:number,z:number)=>
        v.set(x,y,z).applyMatrix4(pivot.matrixWorld).project(view.camera).x*view.width/2
      const c={...defaults,...sample}
      const m=new LeafMotion(c.pageCount,Math.floor(c.pageCount/4),180)
      const grip=row/6-1
      const locate=()=>{
        const b=bindingSection(c,1,m.split),spans=m.spans(c.pageCoupling)
        const surfaces=spans.map((span,i)=>{
          const block=blocks[blockSlot(i,spans.length)]
          block.update(b,span)
          return block.position
        })
        placeBook(pivot,fitBook(b,view,rotation,true,surfaces),{zoom:1,panX:0,panY:0})
        pivot.updateMatrixWorld()
        const slot=spans.length===3?1:dir===1?2:0
        const count=blockRows[slot],r=slot===1?row:0
        const p=blocks[slot].position,k=3*((r+(dir<0?count:0))*COLUMNS+col)
        return project(p[k],slot===1?p[k+1]:grip*b.pageHeight*.5,p[k+2])
      }
      const initial=locate()
      const u=blocks[0].uv[2*col]
      m.grab(dir,grip)
      const predict=gripProjection(view,rotation,true,{zoom:1,panX:0,panY:0})
      const path=grabPath(c,m,u,predict,gripWidth(view.width))
      for(const x of [.15,.27,.36,.49,.62,.74,.86]){
        const dx=-dir*2*Math.abs(initial)*x
        m.scrub(path(dx),dir)
        expect(Math.abs(locate()-initial-dx),[view.width,col,c.thickness,dir,row,x].join('/')).toBeLessThan(3)
      }
    }
  })

  it('follows a short inward stroke on the near side of an oblique spread',()=>{
    const view=views[0],surfaces=inspectionSurfaces(),pivot=new Object3D()
    const vertex=new Vector3(),col=COLUMNS-5,row=6
    const lens={zoom:1,panX:0,panY:0}
    for(const yaw of [0,3,10,18,25,32,38,42,45,48,50,55])for(const dir of [1,-1]){
      const c={...defaults,yaw:dir*yaw-28,pitch:5}
      orientBook(pivot.rotation,c,1)
      const rotation=new Matrix4().makeRotationFromEuler(pivot.rotation)
      const m=new LeafMotion(c.pageCount,3,180)
      const screenX=()=>{
        const {section,sheets}=surfaces(c,m)
        placeBook(pivot,fitBook(section,view,rotation,true,sheets),lens)
        pivot.updateMatrixWorld()
        const moving=sheets.length===3
        const index=moving?1:dir>0?1:0
        const r=(moving?row:0)+(dir<0?(moving?blockRows[1]:2):0)
        vertex.fromArray(sheets[index],3*(r*COLUMNS+col))
        if(!moving)vertex.y=0
        return vertex.applyMatrix4(pivot.matrixWorld).project(view.camera).x*view.width/2
      }
      const initial=screenX(),paper=makeBlock(2)
      paper.update(bindingSection(c,1,m.split),m.spans(0)[0])
      m.grab(dir,0)
      const path=grabPath(c,m,paper.uv[2*col],gripProjection(view,rotation,true,lens),gripWidth(view.width))
      for(const distance of [4,8,12,16,22,26,30,32,38,48,64,96,128]){
        const dx=-dir*distance
        m.scrub(path(dx),0)
        expect(Math.abs(screenX()-initial-dx),[dir,yaw,distance].join('/')).toBeLessThan(2)
      }
    }
  })

  it('tracks a trimmed sheet across a rolling spine at 3× magnification',()=>{
    const view=views[0],camera=new PerspectiveCamera(),pivot=new Object3D()
    const blocks=blockRows.map(n=>makeBlock(n))
    const lens={zoom:3,panX:1.2,panY:-.5}
    alignCamera(camera,view.width,view.height,lens.zoom)
    for(const config of [cases[3],cases[4],cases[5]])for(const dir of [1,-1]){
      const c={...defaults,...config,pageCorner:1,pageCurl:1}
      orientBook(pivot.rotation,c,1)
      const rotation=new Matrix4().makeRotationFromEuler(pivot.rotation)
      const predict=gripProjection(view,rotation,true,lens)
      const start=c.pageCount===2?+(dir<0):10
      const motion=new LeafMotion(c.pageCount,start,180)
      const row=8,material=row/6-1,grip=material*(1-2*c.pageInset/c.height)
      expect(motion.grab(dir,grip)).toBe(true)
      const col=COLUMNS-20,back=dir<0
      // Compare with the actual constrained triangle vertex transformed by
      // Three and a fresh fit of all surfaces, including the turning leaf.
      function screenX(fraction:number){
        motion.scrub(back?1-fraction:fraction,dir)
        const section=bindingSection(c,1,motion.split)
        const spans=motion.spans(c.pageCoupling)
        expect(spans).toHaveLength(3)
        const surfaces=spans.map((span,i)=>{
          blocks[i].update(section,span)
          return blocks[i].position
        })
        placeBook(pivot,fitBook(section,view,rotation,true,surfaces),lens)
        pivot.updateMatrixWorld()
        const i=3*((row+(back?blockRows[1]:0))*COLUMNS+col)
        return new Vector3().fromArray(surfaces[1],i).applyMatrix4(pivot.matrixWorld).project(camera).x*view.width/2
      }
      const initial=screenX(.000001),end=screenX(.999999)
      expect(Math.abs(end-initial)).toBeGreaterThan(150)
      motion.scrub(+back,0)
      const path=grabPath(c,motion,blocks[1].uv[2*col],predict,gripWidth(view.width),{row:material,back})
      for(const fraction of [.16,.25,.35,.38,.45,.5,.63,.74,.84]){
        const dx=(end-initial)*fraction
        const p=path(dx)
        const error=screenX(back?1-p:p)-initial-dx
        expect(Math.abs(error),[c.pageCount,c.thickness,dir,fraction].join('/')).toBeLessThan(2)
      }
    }
  })

  it('keeps the picked point under a pinch across depth, pan, zoom and both lens limits',()=>{
    const screen={innerWidth:1360,innerHeight:850},camera=new PerspectiveCamera(),pivot=new Object3D()
    const fit={scale:1.6,x:1.4,y:-2.5}
    pivot.rotation.set(-.47,.67,.1)
    for(const z of [-6,3,9]){
      const pose={zoom:1.2,panX:-.7,panY:1.8}
      function project(){
        alignCamera(camera,screen.innerWidth,screen.innerHeight,pose.zoom)
        placeBook(pivot,fit,pose)
        pivot.updateMatrixWorld()
        const point=new Vector3(-2,2,z).applyMatrix4(pivot.matrixWorld)
        const unit=panUnit(screen.innerHeight,point.z)
        point.project(camera)
        return {unit,x:(1+point.x)*screen.innerWidth/2,y:(1-point.y)*screen.innerHeight/2}
      }
      for(const [factor,zoom,dx,dy] of [[1.5,1.8,0,0],[5,4,11,-28],[1,4,-21,6],[.01,.4,3,-3]]){
        const before=project(),after={x:before.x+dx,y:before.y+dy}
        zoomView(pose,factor,screen,{before,after,unit:before.unit})
        const actual=project()
        expect(pose.zoom).toBeCloseTo(zoom,10)
        expect(actual.x).toBeCloseTo(after.x,9)
        expect(actual.y).toBeCloseTo(after.y,9)
      }
      const center=pivot.position.clone()
      zoomView(pose,2,screen)
      project()
      expect(pivot.position.distanceTo(center)).toBeLessThan(1e-9)
    }
  })

  it('tracks the spine smoothly as the front cover passes it on a wide book',()=>{
    const c={...defaults,width:250,height:120,thickness:8,pageCount:40,pageCorner:1,pageCurl:1}
    const viewport={width:900,height:760,side:423,above:320,below:278}
    const motion=new LeafMotion(c.pageCount,11,0),blocks=blockRows.map(n=>makeBlock(n))
    const pivot=new Matrix4()
    const path:number[]=[]
    motion.sync(c.pageCount,11,180,c.pageDuration)
    for(let i=0;i<=100;i++){
      if(i)motion.tick(.82/100,c.pageDuration)
      const section=bindingSection(c,motion.opening,motion.split)
      const surfaces=motion.spans(c.pageCoupling).map((s,j,spans)=>{
        const block=blocks[blockSlot(j,spans.length)]
        block.update(section,s)
        return block.position
      })
      pivot.makeRotationFromEuler(orientBook(new Euler(),c,motion.opening))
      path.push(fitBook(section,viewport,pivot,true,surfaces).x*viewport.height/28.5)
    }
    expect(path.at(-1)!-path[0]).toBeGreaterThan(350)
    const steps=path.slice(1).map((x,i)=>x-path[i])
    const changes=steps.slice(1).map((x,i)=>Math.abs(x-steps[i]))
    expect(Math.max(...changes)).toBeLessThan(3)
  })

  it('zooms at the lens without pushing an edge-on jacket past either clipping plane',()=>{
    const camera=new PerspectiveCamera(),pivot=new Object3D(),v=new Vector3()
    const jacket=makeJacket()
    for(const [width,height] of [[1920,600],[390,780],[3440,370]]){
      const frame={width,height,side:width/2-20,above:height/2-60,below:height/2-98}
      for(const [w,h] of [[250,120],[90,320],[150,220]]){
        const c={...defaults,width:w,height:h,thickness:8}
        for(const opening of [0,.5,1])for(const yaw of [-90,-45,0,90]){
          const b=bindingSection(c,opening,3)
          jacket.update(b,c)
          pivot.rotation.set(Math.PI/2,yaw*Math.PI/180,0,'YXZ')
          const fit=fitBook(b,frame,new Matrix4().makeRotationFromEuler(pivot.rotation),false)
          let min=Infinity,max=-Infinity
          for(const zoom of [1,4]){
            alignCamera(camera,width,height,zoom)
            placeBook(pivot,fit,{zoom,panX:1,panY:0})
            pivot.updateMatrixWorld()
            expect(camera.zoom).toBe(zoom)
            expect(pivot.scale.z).toBe(fit.scale)
            expect((pivot.position.x-fit.x)*zoom).toBeCloseTo(1)
            for(let k=0;k<jacket.position.length;k+=3){
              v.fromArray(jacket.position,k).applyMatrix4(pivot.matrixWorld).project(camera)
              min=Math.min(min,v.z);max=Math.max(max,v.z)
            }
          }
          expect(min).toBeGreaterThan(-1)
          expect(max).toBeLessThan(1)
        }
      }
    }
  })
  for(const sample of cases){
    const c={...defaults,...sample,pageCurl:1,pageCorner:1,coverFlex:1,pageCoupling:0,cornerRadius:4}
    const n=Math.ceil(c.pageCount/2)
    it('projects every rendered vertex inside the frame for '+[c.width,c.height,c.thickness,c.pageCount].join('/'),()=>{
      const scan=projectionScan()
      const check=(m:LeafMotion)=>scan.inspect(c,m)
      for(const start of new Set([0,Math.floor(n/2),n])){
        const m=new LeafMotion(c.pageCount,start,0)
        for(let i=0;i<=divisions;i++){m.opening=i/divisions;check(m)}
        if(start===n)continue
        for(const end of new Set([start+1,n])){
          const turn=new LeafMotion(c.pageCount,start,180)
          turn.sync(c.pageCount,end,180,.85)
          turn.turn!.grip=-1
          for(let i=1;i<divisions;i++){turn.turn!.p=i/divisions;check(turn)}
        }
      }
      const summary=scan.result()
      if(divisions===40)console.log(summary)
    },30000)
  }
})
