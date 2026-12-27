import type {BookConfig} from './schema'
import {coverType,drawOrnament} from './coverLayout'

export type CoverFace='cover'|'back'|'spine'

// The editor consumes these 2D surfaces directly. Only the legacy reader
// needs to construct its own Three.js texture for each face.
function canvas(w:number,h:number) {
  const el=document.createElement('canvas'); el.width=w;el.height=h
  const ctx=el.getContext('2d'); if(!ctx) throw new Error('Canvas unavailable')
  return {el,ctx}
}
export function coverSurface(c:BookConfig,face:CoverFace,plate:boolean|'foil'=false){
  const width=face==='spine'?Math.max(64,Math.round(1024*c.thickness/c.height)):1024
  const {el,ctx}=canvas(width,face==='spine'?1024:Math.round(1024*c.height/c.width))
  ctx.fillStyle=plate?'#00ff00':c.coverColor;ctx.fillRect(0,0,el.width,el.height)
  // The embedded shader reads foil coverage from red. Legacy reads the
  // green and blue channels as roughness and metalness, respectively.
  const pigment=plate==='foil'?'#ff80ff':plate?'#0080ff':c.inkColor
  if(face==='cover'){
    const {width:w,height:h}=el
    const family=(size:number)=>'bold '+size+'px Georgia, serif'
    let measured=0
    const type=coverType(c.title,w,h,c.ornament,(size,line)=>{
      if(measured!==size){ctx.font=family(size);measured=size}
      return ctx.measureText(line).width
    })
    const inset=42*type.unit
    ctx.strokeStyle=pigment;ctx.lineWidth=2;ctx.strokeRect(inset,inset,w-2*inset,h-2*inset)
    ctx.fillStyle=pigment;ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.font=(21*type.unit)+'px sans-serif';ctx.fillText(c.subtitle,w/2,h*.17,type.width)
    ctx.font=family(type.font)
    type.lines.forEach((text,i)=>ctx.fillText(text,w/2,type.first+i*type.step,type.width))
    if(c.ornament && !c.coverImage)drawOrnament(ctx,w,h)
    ctx.font=(20*type.unit)+'px sans-serif';ctx.fillText(c.author,w/2,h*.84,type.width)
  }else{
    ctx.fillStyle=pigment
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    if(face==='spine'){
      ctx.translate(el.width/2,el.height/2)
      ctx.rotate(-Math.PI/2)
      ctx.font='bold '+Math.min(56,el.width*.62)+'px Georgia'
      ctx.fillText(c.spineText||c.title,0,0,el.height*.85)
      ctx.setTransform(1,0,0,1,0,0)
    }else{
      ctx.font='38px Georgia'
      ctx.fillText(c.backText,el.width/2,el.height*.5,el.width*.86)
    }
  }
  return el
}

export function paintCoverImage(el:HTMLCanvasElement,c:BookConfig,face:CoverFace,img:HTMLImageElement){
  const zoom=c[`${face}Zoom`], x=c[`${face}X`], y=c[`${face}Y`]
  const ratio=Math.max(el.width/img.width,el.height/img.height)*zoom
  const w=img.width*ratio,h=img.height*ratio
  el.getContext('2d')!.drawImage(img,(el.width-w)*(1+x)/2,(el.height-h)*(1+y)/2,w,h)
}
