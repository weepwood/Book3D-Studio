import type {CanvasTexture} from 'three'
import {RepeatWrapping} from 'three/src/constants.js'
import type {BookConfig} from '../../core/schema'
import type {Span} from '../../core/bound/section'
import {grainSize,paperGrainPattern} from '../../core/pageArt'
import {printSpecimen} from './specimen'
import {pageArtBox} from '../../core/binding'
import type {Kit} from './runtime'

type Page={texture:CanvasTexture,loading?:boolean,failed?:boolean}

function samePrint(old:BookConfig,next:BookConfig,i:number){
  if(old.pageImages[i]!==next.pageImages[i])return false
  if(i!==0||next.pageImages[0])return true
  return old.title===next.title&&old.subtitle===next.subtitle&&
    old.author===next.author&&old.ornament===next.ornament
}

// Used when the stock and size are unchanged. A front-side edit may
// also be visible through the back, but never through the next sheet.
export function needsReprint(old:BookConfig,next:BookConfig,i:number){
  if(i<0)return false
  if(i>=next.pageCount||!samePrint(old,next,i))return true
  const other=i^1
  const before=other<old.pageCount?old.pageBleed:0
  const after=other<next.pageCount?next.pageBleed:0
  return before!==after||!!after&&!samePrint(old,next,other)
}

function canvas(w:number,h:number){
  const surface=document.createElement('canvas')
  surface.width=w;surface.height=h
  return surface
}
function paintFace(ctx:CanvasRenderingContext2D,c:BookConfig,index:number,image?:HTMLImageElement){
  const {width:w,height:h}=ctx.canvas
  const inset=Math.min(.24,.115+.19*(c.thickness-2*c.boardThickness)/c.width)
  if(image){
    const box=pageArtBox(index,w,h,image.naturalWidth,image.naturalHeight,inset)
    ctx.drawImage(image,box.x,box.y,box.w,box.h)
  }else printSpecimen(ctx,c,index,Math.round(w*(inset-.075)))
}
async function decode(source?:string){
  if(!source)return
  const image=new Image()
  image.src=source
  await image.decode()
  return image
}
function background(surface:HTMLCanvasElement,color:string){
  const ctx=surface.getContext('2d')!
  ctx.fillStyle=color;ctx.fillRect(0,0,surface.width,surface.height)
  ctx.fillStyle=paperGrainPattern(ctx);ctx.fillRect(0,0,surface.width,surface.height)
  return ctx
}

// Aperiodic widths retain a little tonal variation after mip filtering.
// One tile spans 8 mm of thickness. The UV origin is the same on adjoining
// blocks so the edge grain does not restart when a leaf is lifted.
function cutPaper(color:string){
  const surface=canvas(512,128)
  const ctx=background(surface,color)
  let seed=61
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  for(let x=0;x<512;){
    const band=Math.round(10+rand()*14)
    ctx.fillStyle='rgba(57,40,19,'+rand()*.095+')'
    ctx.fillRect(x,0,band,128)
    ctx.fillStyle='rgba(43,31,15,'+(.16+rand()*.18)+')'
    ctx.fillRect(x,0,2,128)
    ctx.fillStyle='#fffef134';ctx.fillRect(x+2,0,3,128)
    x+=band
  }
  return surface
}

export class PageCache {
  private entries=new Map<number,Page>()
  private visible=new Set<number>()
  private decoding=new Map<string,Promise<HTMLImageElement|undefined>>()
  private config:BookConfig
  private edge?:CanvasTexture
  private sizeTimer?:number
  private warmTimer?:number
  private pending?:BookConfig
  constructor(private kit:Kit,c:BookConfig,private refresh:()=>void,private upload:(face:CanvasTexture)=>void){
    this.config=c
  }
  update(c:BookConfig){
    const old=this.config
    const changed=old.pageImages!==c.pageImages||old.pageCount!==c.pageCount||
      old.paperColor!==c.paperColor||old.title!==c.title||old.subtitle!==c.subtitle||
      old.author!==c.author||old.ornament!==c.ornament||old.pageBleed!==c.pageBleed
    const resized=old.width!==c.width||old.height!==c.height||old.thickness!==c.thickness||old.boardThickness!==c.boardThickness||old.pageInset!==c.pageInset
    if(!changed&&resized){
      // Geometry follows the slider immediately. Reflow the text only
      // once at the final size, or synchronously before a PNG capture.
      this.pending=c
      clearTimeout(this.sizeTimer)
      this.sizeTimer=window.setTimeout(()=>{this.flush();this.refresh()},120)
      return
    }
    clearTimeout(this.sizeTimer)
    this.pending=undefined
    if(changed){
      if(resized||old.paperColor!==c.paperColor)this.clear()
      else{
        clearTimeout(this.warmTimer)
        for(const [i,page] of this.entries){
          if(!needsReprint(old,c,i))continue
          page.texture.dispose()
          this.entries.delete(i)
        }
      }
    }
    this.config=c
  }
  flush(){
    if(!this.pending)return false
    this.config=this.pending
    this.clear()
    return true
  }
  private fromCanvas(surface:HTMLCanvasElement){
    const texture=new this.kit.CanvasTexture(surface)
    texture.colorSpace=this.kit.SRGBColorSpace
    texture.anisotropy=4
    return texture
  }
  private image(src?:string){
    if(!src)return
    const found=this.decoding.get(src)
    if(found)return found
    // Both faces may request the same source for bleed-through.
    const job=decode(src).finally(()=>{
      if(this.decoding.get(src)===job)this.decoding.delete(src)
    })
    this.decoding.set(src,job)
    return job
  }
  // Resolve the entire next spread before replacing any material or
  // presenting its page number. Background warming never blocks a capture.
  prepare(spans:Span[]){
    clearTimeout(this.warmTimer)
    this.visible.clear()
    if(!this.config.pageImages.length)return true
    for(const span of spans){
      for(const index of [span.lo*2-2,span.hi*2-3]){
        this.visible.add(index>=0&&index<this.config.pageCount?index:-1)
      }
    }
    let ready=true
    for(const index of this.visible){
      if(!this.entries.has(index))this.face(index)
      const p=this.entries.get(index)!
      if(p.failed)throw Error('内页贴图加载失败')
      if(p.loading)ready=false
    }
    return ready
  }
  edges(){
    if(!this.edge){
      this.edge=this.fromCanvas(cutPaper(this.config.paperColor))
      this.edge.wrapS=this.edge.wrapT=RepeatWrapping
    }
    return this.edge
  }
  face(page:number){
    const c=this.config,index=page>=0&&page<c.pageCount?page:-1
    const old=this.entries.get(index)
    if(old){
      this.entries.delete(index)
      this.entries.set(index,old)
      return old.texture
    }
    const ratio=(c.width-c.pageInset)/(c.height-2*c.pageInset)
    const w=Math.round(Math.min(1440,1440*ratio)),h=Math.round(Math.min(1440,1440/ratio))
    const surface=index===-1?canvas(grainSize,grainSize):canvas(w,h)
    const ctx=background(surface,c.paperColor)
    const entry:Page={texture:this.fromCanvas(surface)}
    this.entries.set(index,entry)
    if(index===-1){
      // Repeat one fibre tile on the flyleaves at the same physical scale
      // as the inked pages, including when the book is landscape.
      entry.texture.wrapS=entry.texture.wrapT=RepeatWrapping
      entry.texture.repeat.set(w/grainSize,h/grainSize)
    }else{
      const other=index^1
      const bleed=c.pageBleed>0&&other<c.pageCount
      const paint=(own?:HTMLImageElement,reverse?:HTMLImageElement)=>{
        if(this.entries.get(index)!==entry)return
        paintFace(ctx,c,index,own)
        if(bleed){
          ctx.save()
          ctx.globalAlpha=c.pageBleed*(reverse?1:.68)
          ctx.globalCompositeOperation='multiply'
          ctx.translate(surface.width,0);ctx.scale(-1,1)
          paintFace(ctx,c,other,reverse)
          ctx.restore()
        }
        entry.texture.needsUpdate=true
      }
      const front=c.pageImages[index],back=bleed?c.pageImages[other]:undefined
      if(front||back){
        entry.loading=true
        Promise.all([this.image(front),this.image(back)]).then(([a,b])=>{
          paint(a,b)
        }).catch(()=>{entry.failed=true}).finally(()=>{
          entry.loading=false
          if(this.entries.get(index)!==entry)return
          if(this.visible.has(index))this.refresh()
          else if(!entry.failed)this.upload(entry.texture)
        })
      }else paint()
    }
    if(this.entries.size>9){
      const first=Array.from(this.entries.keys()).find(n=>!this.visible.has(n))!
      this.entries.get(first)!.texture.dispose()
      this.entries.delete(first)
    }
    return entry.texture
  }
  warm(index:number,closed:boolean,reverse:boolean){
    clearTimeout(this.warmTimer)
    if(this.pending)return
    // Prepare the upcoming spread behind the closed cover. Once open,
    // only warm neighbours of the visible spread, one surface per task.
    const right=2*index
    const ahead=[right+1,right+2],behind=[right-2,right-3]
    const nearby=reverse?behind.concat(ahead):ahead.concat(behind)
    const queue=(closed?[right,right-1]:nearby).filter(n=>n>=0&&n<this.config.pageCount)
    const next=()=>{
      if(document.hidden||this.pending)return
      const page=queue.shift()!
      const texture=this.face(page)
      const entry=this.entries.get(page)!
      if(!entry.loading&&!entry.failed)this.upload(texture)
      if(queue.length)this.warmTimer=window.setTimeout(next,40)
    }
    if(queue.length)this.warmTimer=window.setTimeout(next,60)
  }
  clear(){
    clearTimeout(this.warmTimer);clearTimeout(this.sizeTimer)
    this.pending=undefined
    this.entries.forEach(p=>p.texture.dispose())
    this.entries.clear()
    this.visible.clear()
    this.decoding.clear()
    this.edge?.dispose()
    this.edge=undefined
  }
}
