/// <reference types="vite/client" />
import {describe,it,expect} from 'vitest'
import {Euler,Matrix4,Object3D,PerspectiveCamera,Vector3} from 'three'
import {defaults,type BookConfig} from '../src/core/schema'
import {LeafMotion} from '../src/core/bound/motion'
import {grabPath,gripWidth} from '../src/core/bound/grab'
import {bindingSection,COLUMNS} from '../src/core/bound/section'
import {blockRows,blockSlot,makeBlock} from '../src/core/bound/block'
import {makeJacket} from '../src/core/bound/jacket'
import {alignCamera,fitBook,orientBook,panUnit,placeBook,tableZ,zoomView} from '../src/editor/bound/framing'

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
      const path=grabPath(c,m,u,project,gripWidth(view.width))
      for(const x of [.15,.27,.36,.49,.62,.74,.86]){
        const dx=-dir*2*Math.abs(initial)*x
        m.scrub(path(dx),dir)
        expect(Math.abs(locate()-initial-dx),[view.width,col,c.thickness,dir,row,x].join('/')).toBeLessThan(3)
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
      const jacket=makeJacket(),blocks=blockRows.map(rows=>makeBlock(rows))
      const v=new Vector3(),matrix=new Matrix4()
      let projected=0,worst=-Infinity
      const check=(m:LeafMotion)=>{
        const b=bindingSection(c,m.opening,m.split)
        jacket.update(b,c)
        const surfaces=m.spans(c.pageCoupling).map((s,i,list)=>{
          const block=blocks[blockSlot(i,list.length)]
          block.update(b,s)
          return block.position
        })
        const pivot=new Matrix4().makeRotationFromEuler(orientBook(new Euler(),c,m.opening))
        for(const viewport of views){
          const {width,height,camera,above,below}=viewport
          const fit=fitBook(b,viewport,pivot,true,surfaces)
          matrix.copy(pivot).scale(v.setScalar(fit.scale)).setPosition(fit.x,fit.y,tableZ)
            .premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix)
          for(const points of [jacket.position,...surfaces]){
            for(let j=0;j<points.length;j+=3){
              v.fromArray(points,j).applyMatrix4(matrix)
              const x=Math.abs(v.x)*width/2,y=v.y*height/2
              worst=Math.max(worst,x-width/2,y-above-12,-y-below-12)
            }
          }
          projected++
        }
      }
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
      expect(worst).toBeLessThan(0)
      if(divisions===40)console.log({projected,margin:-worst})
    },30000)
  }
})
