import {arcLength,COLUMNS,HINGE_STEPS,layerDepth,traceSheet,smooth,type Span,type Section} from './section'

// A resting stack is an extrusion. Only the moving packet twists.
export const blockRows=[2,13,2] as const
export const blockSlot=(i:number,count:number)=>count===2&&i===1?2:i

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
  const reference=new Float32Array(rows>2?3*faceSize:0)
  const heights=new Float64Array(rows)
  let layout:{hinge:number,length:number,sheet:number,lo:number,hi:number}|undefined
  let cutChanged=false

  // Two alternating length constraints. Twisting the leading corner moves
  // rows apart in XZ, so shorten their projected Y spacing. Then project
  // each row back onto its unstretched material length, keeping the root.
  function constrain(base:number,height:number){
    reference.set(position.subarray(base,base+3*faceSize))
    const spacing2=(height/(rows-1))**2
    const stride=3*COLUMNS
    for(let pass=0;pass<2;pass++){
      for(let j=0;j<stride;j+=3){
        for(let r=1;r<rows;r++){
          const i=base+j+r*stride
          const dx=position[i]-position[i-stride],dz=position[i+2]-position[i-stride+2]
          heights[r]=heights[r-1]+Math.sqrt(Math.max(0,spacing2-dx*dx-dz*dz))
        }
        for(let r=0;r<rows;r++){
          position[base+j+r*stride+1]=heights[r]-heights[rows-1]*.5
        }
      }
      for(let r=0;r<rows;r++){
        for(let j=3;j<stride;j+=3){
          const k=j+r*stride,i=base+k
          const dy=position[i+1]-position[i-2]
          const dx=reference[k]-reference[k-3],dz=reference[k+2]-reference[k-1]
          const projected=Math.sqrt(Math.max(0,1-dy*dy/(dx*dx+dz*dz)))
          position[i]=position[i-3]+dx*projected
          position[i+2]=position[i-1]+dz*projected
        }
      }
    }
  }
  const update=(b:Section,span:Span)=>{
    // U is measured on undeformed stock. Tint, edge grain and UVs only
    // change when the material interval or the book dimensions change.
    const changed=!layout||layout.hinge!==b.hinge||layout.length!==b.length||
      layout.sheet!==b.sheet||layout.lo!==span.lo||layout.hi!==span.hi
    if(changed)layout={hinge:b.hinge,length:b.length,sheet:b.sheet,lo:span.lo,hi:span.hi}
    for(let face=0;face<2;face++){
      const level=face?span.hi:span.lo
      for(let row=0;row<rows;row++){
        const v=row/(rows-1)
        // Every row on this face has the same sewn arc. Keep that prefix
        // in sample. Without corner twist the entire contour is identical.
        if(!row || (span.grip&&b.corner))traceSheet(b,span,level,2*v-1,sample,COLUMNS,row?HINGE_STEPS:0)
        const base=faceSize*face+row*COLUMNS
        for(let col=0;col<COLUMNS;col++){
          const i=base+col,p=3*i,r=3*col
          position[p]=sample[r]
          position[p+1]=(v-.5)*b.pageHeight
          position[p+2]=sample[r+1]
          if(!changed)continue
          const u=sample[r+2]
          uv[2*i]=face?1-u:u
          uv[2*i+1]=v
          const occlusion=1-smooth(u*b.length/Math.min(2.1,b.length*.16))
          color[p]=1-occlusion*.38
          color[p+1]=1-occlusion*.41
          color[p+2]=1-occlusion*.46
        }
      }
      if(rows>2&&span.grip&&(span.drag||span.lift))constrain(3*face*faceSize,b.pageHeight)
    }
    // Join both contours by *bend fraction* in the hinge, then by
    // distance along the unbound page. Simply joining corresponding UV
    // indices folds the head/tail back over themselves on thick bindings.
    const angle=b.aperture*span.progress-b.back
    const a=arcLength(b,angle,layerDepth(b,span,span.lo))
    const d=arcLength(b,angle,layerDepth(b,span,span.hi))
    const station=(s:number,arc:number)=>s<arc?s/arc:1+(s-arc)/(b.length-arc)
    cutChanged=false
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
        const left=base+i*2,right=base+j*2+1
        const next=advance?base+2*(++i):base+2*(++j)+1
        if(index[at]!==left||index[at+1]!==right||index[at+2]!==next){
          index[at]=left
          index[at+1]=right
          index[at+2]=next
          cutChanged=true
        }
        at+=3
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
          if(!changed)continue
          uv[dst*2]=(face?span.hi:span.lo)*b.sheet/.8
          uv[dst*2+1]=n/(strip.length-1)*6
          const shade=side===3?.64:.93
          color[i]=color[i+1]=color[i+2]=shade
        }
      }
    }
    return changed
  }
  return {position,uv,color,index,faceIndices,update,get cutChanged(){return cutChanged}}
}
