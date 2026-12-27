/// <reference types="vite/client" />
import {describe,it,expect} from 'vitest'
import {Euler,Matrix4,PerspectiveCamera,Vector3} from 'three'
import {defaults,type BookConfig} from '../src/core/schema'
import {LeafMotion} from '../src/core/bound/motion'
import {bindingSection,smooth} from '../src/core/bound/section'
import {blockRows,blockSlot,makeBlock} from '../src/core/bound/block'
import {makeJacket} from '../src/core/bound/jacket'
import {alignCamera,fitBook,tableZ} from '../src/editor/bound/framing'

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
        const f=smooth(m.opening),rad=Math.PI/180
        const pivot=new Matrix4().makeRotationFromEuler(new Euler(
          (c.pitch+4-24*f)*rad,(c.yaw+58-30*f)*rad,(1-f)*3*rad,'YXZ'))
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
