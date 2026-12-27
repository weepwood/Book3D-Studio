/// <reference types="vite/client" />
import {expect,it} from 'vitest'
import {blockRows,makeBlock} from '../src/core/bound/block'
import {grabPath} from '../src/core/bound/grab'
import {LeafMotion} from '../src/core/bound/motion'
import {bindingSection,COLUMNS} from '../src/core/bound/section'
import {defaults} from '../src/core/schema'

// The resting stacks are straight extrusions along Y. Compare each final
// Float32 row to the neighbouring printed face in XZ. Use segment crossings
// rather than a height lookup: a rounded hinge need not be monotone in X.
// Contacts at the common root are intentional. The full triangle tests
// separately handle coplanarity, cuts and intersections between rows.
function crosses(p:Float32Array,i:number,q:Float32Array,j:number){
  const x=p[i],z=p[i+2],u=p[i+3],v=p[i+5]
  const a=q[j],b=q[j+2],c=q[j+3],d=q[j+5]
  if(Math.min(x,u)>Math.max(a,c)||Math.max(x,u)<Math.min(a,c)||
    Math.min(z,v)>Math.max(b,d)||Math.max(z,v)<Math.min(b,d))return false
  const left=(u-x)*(b-z)-(v-z)*(a-x),right=(u-x)*(d-z)-(v-z)*(c-x)
  if(left*right>=0)return false
  return ((c-a)*(z-b)-(d-b)*(x-a))*((c-a)*(v-b)-(d-b)*(u-a))<0
}

function findCrossing(blocks:ReturnType<typeof makeBlock>[]){
  const sheet=blocks[1].position,rows=blockRows[1],stride=3*COLUMNS
  for(let side=0;side<2;side++){
    const stack=blocks[side*2].position
    const offset=(1-side)*blockRows[side*2]*stride
    for(let row=0;row<rows;row++){
      const base=(side*rows+row)*stride
      for(let i=base;i<base+stride-3;i+=3){
        for(let j=offset;j<offset+stride-3;j+=3){
          if(crosses(sheet,i,stack,j))return {side,row,column:(i-base)/3,stackColumn:(j-offset)/3}
        }
      }
    }
  }
}

it('distinguishes a profile crossing from a shared root and a near miss',()=>{
  const line=(x:number,z:number,u:number,v:number)=>new Float32Array([x,0,z,u,0,v])
  const hinge=line(0,0,0,1)
  expect(crosses(hinge,0,line(-1,.4,1,.6),0)).toBe(true)
  expect(crosses(hinge,0,line(0,0,1,.7),0)).toBe(false)
  expect(crosses(hinge,0,line(-1,.4,-.000001,.4),0)).toBe(false)
})

if(import.meta.env.MODE==='stress'){
  it('checks both adjacent stacks on every row throughout a held turn',async()=>{
    const blocks=blockRows.map(n=>makeBlock(n))
    let heldPoses=0
    for(const [width,height,thickness,boardThickness] of [
      [90,320,8,3],[150,220,8.83,2.5],[250,120,8,3],[250,320,25,2],
      [250,270,40,2],[250,320,56,.8],[150,270,60,3],[250,270,80,2]
    ]){
      const c={...defaults,width,height,thickness,boardThickness,pageCount:40,
        pageInset:3,pageCurl:1,pageCorner:1,coverFlex:1,autoThickness:false}
      for(const start of [0,10,12,19])for(const dir of [1,-1]){
        const grips=[
          [.5,-1,.75],[.63,1,.75],[.72,-1,1.1],[.84,-1,1.5],
          [1,1,1.5],[.82,1,1.65],[.85,-1,2.1],[.84,-1,4.2]
        ]
        for(const [u,grip,ratio] of grips){
          const m=new LeafMotion(c.pageCount,dir>0?start:20-start,180)
          if(grip>0){m.hint(dir,grip,.18);m.tick(1,.85)}
          if(!m.grab(dir,grip))throw Error('Missed held profile')
          grabPath(c,m,u,(x,_y,z)=>20*(x+dir*ratio*z),180)
          for(let step=1;step<100;step++){
            const d=step/100
            m.scrub(dir>0?d:1-d,0)
            const section=bindingSection(c,1,m.split)
            const spans=m.spans(c.pageCoupling)
            if(spans.length!==3)throw Error('Lost the middle sheet')
            for(let i=0;i<3;i++)blocks[i].update(section,spans[i])
            const crossing=findCrossing(blocks)
            if(crossing)throw Error(JSON.stringify({c,start,dir,u,grip,ratio,d,crossing}))
            heldPoses++
          }
        }
        await new Promise(resolve=>setTimeout(resolve,0))
      }
    }
    console.log({heldPoses,profiles:heldPoses*2*blockRows[1]})
  },180000)
}
