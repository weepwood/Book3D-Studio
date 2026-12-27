import {arcLength,COLUMNS,traceSheet,smooth,type Span,type Section} from './section'

// The top and bottom of a stack are different offsets of one spine. The
// perimeter reuses their exact positions, with its own UVs and hard normals.
export function makeBlock(rows:number,arrays:Pick<typeof globalThis,'Float32Array'|'Uint16Array'>=globalThis) {
  const faceSize=COLUMNS*rows,last=faceSize-1
  const strips=[
    Array.from({length:COLUMNS},(_,i)=>i),
    Array.from({length:rows},(_,i)=>(i+1)*COLUMNS-1),
    Array.from({length:COLUMNS},(_,i)=>last-i),
    Array.from({length:rows},(_,i)=>(rows-i-1)*COLUMNS)
  ]
  const size=2*faceSize+2*(2*COLUMNS+2*rows)
  const position=new arrays.Float32Array(size*3),uv=new arrays.Float32Array(size*2),color=new arrays.Float32Array(size*3)
  const indices:number[]=[]
  for(let face=0;face<2;face++){
    for(let v=0;v<rows-1;v++){
      for(let u=0;u<COLUMNS-1;u++){
        const i=face*faceSize+v*COLUMNS+u,j=i+COLUMNS
        if(face===0)indices.push(i,i+1,j, i+1,j+1,j)
        else indices.push(i,j,i+1, i+1,j,j+1)
      }
    }
  }
  const faceIndices=indices.length/2
  let edge=2*faceSize
  for(const strip of strips){
    for(let i=0;i<strip.length-1;i++,edge+=2)indices.push(edge,edge+1,edge+2,edge+1,edge+3,edge+2)
    edge+=2
  }
  const index=new arrays.Uint16Array(indices)
  const sample=new Float64Array(COLUMNS*3)
  const update=(b:Section,span:Span)=>{
    for(let face=0;face<2;face++){
      const level=face?span.hi:span.lo
      for(let row=0;row<rows;row++){
        const v=row/(rows-1)
        if(!row || span.grip)traceSheet(b,span,level,2*v-1,sample)
        const base=faceSize*face+row*COLUMNS
        for(let col=0;col<COLUMNS;col++){
          const i=base+col,p=3*i,r=3*col
          position[p]=sample[r]
          position[p+1]=(v-.5)*b.pageHeight
          position[p+2]=sample[r+1]
          const u=sample[r+2]
          uv[2*i]=face?1-u:u
          uv[2*i+1]=v
          const occlusion=1-smooth(u*b.length/Math.min(2.1,b.length*.16))
          color[p]=1-occlusion*.38
          color[p+1]=1-occlusion*.41
          color[p+2]=1-occlusion*.46
        }
      }
    }
    // Join both contours by *bend fraction* in the hinge, then by
    // distance along the unbound page. Simply joining corresponding UV
    // indices folds the head/tail back over themselves on thick bindings.
    const angle=b.aperture*span.progress-b.back
    const a=arcLength(b,angle,b.stock-span.lo*b.sheet)
    const d=arcLength(b,angle,b.stock-span.hi*b.sheet)
    const station=(s:number,arc:number)=>s<arc?s/arc:1+(s-arc)/(b.length-arc)
    const zip=(base:number,reverse:boolean,at:number)=>{
      const start=reverse?COLUMNS-1:0,dir=reverse?-1:1
      let i=0,j=0
      while(i<COLUMNS-1||j<COLUMNS-1){
        const l=start+dir*(i+1),r=start+dir*(j+1)
        let advance=j===COLUMNS-1
        if(!advance&&i<COLUMNS-1){
          const left=station(uv[l*2]*b.length,a),right=station(uv[r*2]*b.length,d)
          advance=reverse?left>right:left<right
        }
        index[at++]=base+i*2
        index[at++]=base+j*2+1
        index[at++]=advance?base+2*(++i):base+2*(++j)+1
      }
    }
    zip(2*faceSize,false,faceIndices*2)
    zip(2*(faceSize+COLUMNS+rows),true,faceIndices*2+6*(COLUMNS+rows-2))
    let dst=2*faceSize
    for(const [side,strip] of strips.entries()){
      for(const [n,src] of strip.entries()){
        for(let face=0;face<2;face++,dst++){
          const j=(face*faceSize+src)*3,i=dst*3
          position[i]=position[j];position[i+1]=position[j+1];position[i+2]=position[j+2]
          uv[dst*2]=(face?span.hi:span.lo)*b.sheet/.065
          uv[dst*2+1]=n/(strip.length-1)*6
          const shade=side===3?.64:.93
          color[i]=color[i+1]=color[i+2]=shade
        }
      }
    }
  }
  return {position,uv,color,index,faceIndices,update}
}
