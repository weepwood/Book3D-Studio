import type {BookConfig} from './schema'

export const passages=[
  ['01','A way of seeing','A book is an invitation to notice the details that usually go unseen. Begin with a question, then make room for an unexpected answer.'],
  ['02','The shape of an idea','An idea becomes tangible through the choices we make: the materials, the scale, the space around it. Design is a practice of paying attention.'],
  ['03','Small experiments','Build a small thing. Observe what happens. Keep what works and change what does not. The next attempt begins with what the last one taught us.'],
  ['04','A slower rhythm','Some things reward patience. A page, a conversation, a careful observation: each makes time for a different kind of understanding.']
]
export const grainSize=160
let grainTile:HTMLCanvasElement|null=null
// Deterministic paper fibre tile baked into the page texture. It gives the
// page a tactile surface even without the per-pixel shader grain (lite mode)
// and avoids shimmering between software/hardware renderers.
export function paperGrainPattern(ctx:CanvasRenderingContext2D){
  if(!grainTile){
    const size=grainSize,el=document.createElement('canvas');el.width=el.height=size
    const g=el.getContext('2d')!,image=g.createImageData(size,size),data=image.data
    let seed=0x9e3779b9
    for(let i=0;i<size*size;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const v=seed/4294967296,dark=v<.5
      data[i*4]=dark?58:255;data[i*4+1]=dark?52:252;data[i*4+2]=dark?42:244
      data[i*4+3]=dark?(v*2)*.075*255:((v-.5)*2)*.06*255
    }
    g.putImageData(image,0,0);grainTile=el
  }
  return ctx.createPattern(grainTile,'repeat')!
}
// Scale sample type against the short edge. Width alone makes the
// running head collide with the title on wide landscape formats.
export function printSample(ctx:CanvasRenderingContext2D,c:BookConfig,index:number,gutter=0){
  const {width:w,height:h}=ctx.canvas
  const s=Math.min(w/640,h/575),px=(n:number)=>n*s
  ctx.save()
  const outer=Math.max(px(48),w*.055)
  const left=outer+(index%2?0:gutter)
  const width=w-2*outer-gutter
  if(index>=0&&index<c.pageCount){
    const [chapter,title,text]=passages[index%passages.length]
    ctx.fillStyle='#38372e';ctx.font=px(18)+'px serif';ctx.fillText('FIELD NOTES  /  '+chapter,left,px(65))
    ctx.strokeStyle='#a6a18e';ctx.beginPath();ctx.moveTo(left,px(84));ctx.lineTo(left+width,px(84));ctx.stroke()
    ctx.font=px(38)+'px Georgia';ctx.fillText(index===0?c.title:title,left,h*.23,width)
    ctx.font=px(24)+'px Georgia';let y=h*.34
    let line=''
    for(const word of text.split(' ')){
      const next=line?line+' '+word:word
      if(line && ctx.measureText(next).width>width){
        if(y>h-px(90))break
        ctx.fillText(line,left,y)
        y+=px(34)
        line=word
      }else line=next
    }
    if(line && y<=h-px(90))ctx.fillText(line,left,y)
    ctx.font=px(18)+'px serif';ctx.textAlign='center';ctx.fillText(String(index+1),w/2,h-px(42))
  }
  ctx.restore()
}
