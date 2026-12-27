import {boardPoint,clamp01,smooth,type Section} from './section'
import type {BookConfig} from '../schema'

type Arrays=Pick<typeof globalThis,'Float32Array'|'Uint16Array'>
type Style=Pick<BookConfig,'cornerRadius'|'spineStyle'>
type Station={front:boolean,part:'board'|'bend'|'round'|'spine'|'corner',t:number}

const roundSteps=7
const path:Station[]=[]
const panel=(front:boolean)=>{
  const part:Station[]=[]
  const steps=(n:number,kind:Station['part'],first=1)=>{
    for(let i=first;i<=n;i++)part.push({front,part:kind,t:i/n})
  }
  steps(roundSteps,'round',0)
  steps(24,'bend')
  steps(4,'board')
  steps(7,'corner')
  path.push(...(front?part:part.reverse()))
}
panel(false)
for(let i=1;i<16;i++)path.push({front:true,part:'spine',t:i/16})
panel(true)

// Each station is a closed ring around the jacket stock, in (thickness,
// height). The long segments are the cloth and the pastedown. Additional
// closely spaced vertices roll the cut edges over into the lining.
const ring=[
  [1,-1,1],[1,1,1],[.96,1,.46],[.85,1,.10],[.73,1,0],
  [.27,1,0],[.15,1,.10],[.04,1,.46],[0,1,1],[0,1,2],
  [0,-1,2],[0,-1,1],[.04,-1,.46],[.15,-1,.10],[.27,-1,0],
  [.73,-1,0],[.85,-1,.10],[.96,-1,.46]
] as const

// One watertight sweep from the back fore-edge, through the entire spine
// to the front fore-edge. The lining shares vertices with the cloth. No
// independent strips need to be aligned after opening or resizing.
export function makeJacket(arrays:Arrays=globalThis){
  const stride=ring.length,last=path.length-1,cap=stride*path.length
  const position=new arrays.Float32Array((cap+2)*3)
  const uv=new arrays.Float32Array((cap+2)*2)
  const cloth:number[]=[],lining:number[]=[]
  for(let row=0;row<last;row++){
    for(let i=0;i<stride;i++){
      const a=row*stride+i,b=row*stride+(i+1)%stride
      const dst=i===9&&row>=7&&row<last-7?lining:cloth
      dst.push(a,a+stride,b,b,a+stride,b+stride)
    }
  }
  for(let i=0;i<stride;i++){
    const k=(i+1)%stride
    cloth.push(cap,i,k,cap+1,last*stride+k,last*stride+i)
  }
  const index=new arrays.Uint16Array([...cloth,...lining])
  const outside={x:0,z:0},inside={x:0,z:0}
  function update(b:Section,c:Style){
    const h=b.halfCore,shell=b.board,cut=Math.max(.012,c.cornerRadius*.1)
    const edge=clamp01((b.width-b.length)/.36)*.12+.04
    const corner=Math.max(cut,edge)
    const flat=c.spineStyle==='square'
    const spine=shell*.61,glue=.005
    for(let row=0;row<path.length;row++){
      const {front,part,t}=path[row],sign=front?1:-1
      let height=b.height*.5,atlasU=0
      if(part==='spine'){
        const depth=2*t-1
        boardPoint(b,true,-spine*(1+(flat?0:.27)*(1-depth*depth)),h*depth,outside)
        boardPoint(b,true,-glue,(h-glue)*depth,inside)
        atlasU=.5+depth*.038
      }else if(part==='round'){
        const a=t*Math.PI*.5
        const x=flat?Math.sqrt(Math.cos(a)):Math.cos(a)
        const z=flat?Math.sqrt(Math.sin(a)):Math.sin(a)
        boardPoint(b,front,-spine*x,sign*(h+spine*z),outside)
        boardPoint(b,front,-glue*Math.cos(a),sign*(h-glue+glue*Math.sin(a)),inside)
        atlasU=.5+sign*(.038+.002*t)
      }else{
        let width=b.hinge*t
        if(part==='board')width=b.hinge+(b.width-corner-b.hinge)*t
        if(part==='corner'){
          const a=t*Math.PI*.5
          width=b.width-corner+corner*Math.sin(a)
          height-=cut*(1-Math.cos(a))
        }
        // A shallow channel in the covering cloth permits the board to flex.
        const bevel=part==='bend'?.61-.26*smooth(t/.46)+.65*smooth((t-.46)/.54):1
        boardPoint(b,front,width,sign*(h+shell*bevel),outside)
        boardPoint(b,front,width,sign*h,inside)
        atlasU=.5+sign*(.04+.458*width/b.width)
      }
      for(let k=0;k<stride;k++){
        const [ratio,side,bevel]=ring[k],id=row*stride+k
        const y=side*(height-(bevel===2?edge:bevel*Math.min(edge*.6,shell*.22)))
        position[3*id]=inside.x+(outside.x-inside.x)*ratio
        position[3*id+1]=y
        position[3*id+2]=inside.z+(outside.z-inside.z)*ratio
        uv[2*id]=atlasU
        uv[2*id+1]=k===0||k===1?.60-.792*y/b.height:side===1?.202:.998
      }
      if(row===0||row===last){
        const id=cap+Number(row===last)
        position[3*id]=(outside.x+inside.x)*.5
        position[3*id+2]=(outside.z+inside.z)*.5
        uv[2*id]=atlasU;uv[2*id+1]=.6
      }
    }
  }
  return {position,uv,index,clothSize:cloth.length,update}
}
