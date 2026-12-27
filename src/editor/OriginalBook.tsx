import {pageArtBox,stackScale} from '../core/binding'
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from 'react'
import type {BookConfig} from '../core/schema'
import {pageTexture,READ_ANGLE} from '../core/pages'
import {cover} from '../core/book'

export type ReaderControls={
  capture:(scale:number,transparent:boolean,edge?:number)=>Promise<Blob>
  zoomReading:(factor:number)=>void
}
type Props={ref:Ref<ReaderControls>,config:BookConfig,view:string,orbit:boolean,revision:number,
  onTurn:(i:number)=>void,onRead:(open:boolean)=>void}
type Reader=Window & {
  mountStudioBook:(options:{
    pages:string[],maps:Record<string,string>,thickness:number,stackThicknessPct:number,index:number,reading:boolean,settings:BookConfig,
    onTurn:Props['onTurn'],onRead:Props['onRead'],onReady:()=>void
  })=>void
  updateStudioBook?:(index:number,reading:boolean,settings:BookConfig)=>void
  studioRemember:()=>object
  studioRestore:(pose:object|null)=>void
  studioArtwork:(maps:Record<string,string>,valid:()=>boolean)=>Promise<void>
  studioFirstPage:(image:string)=>void
  studioPose:(view:string,orbit:boolean,revision:number)=>void
  studioCapture:ReaderControls['capture']
  studioZoom:ReaderControls['zoomReading']
}

// Match the GLB's UV layout. Keep the upper fifth for the inside cover.
async function atlas(config:BookConfig){
  const canvas=document.createElement('canvas'),plate=document.createElement('canvas')
  canvas.width=plate.width=1800
  canvas.height=plate.height=1500
  const ctx=canvas.getContext('2d')!,mask=plate.getContext('2d')!
  ctx.fillStyle=config.coverColor
  ctx.fillRect(0,0,1800,1500)
  mask.fillStyle='#00ff00'
  mask.fillRect(0,0,1800,1500)
  for(const face of ['back','spine','cover'] as const){
    const src=config[face==='cover'?'coverImage':face==='back'?'backImage':'spineImage']
    let done!:()=>void
    let failed!:()=>void
    const loaded=new Promise<void>((resolve,reject)=>{
      done=resolve
      failed=()=>reject(new Error('封面贴图加载失败'))
    })
    const texture=cover(config,face,false,failed)
    texture.userData.invalidate=done
    if(src)try{await loaded}catch(error){texture.dispose();throw error}
    const rect:[number,number,number,number]=[face==='back'?0:face==='spine'?830:970,300,face==='spine'?140:830,1200]
    ctx.drawImage(texture.image,...rect)
    texture.dispose()
    if(!src){
      const lettering=cover(config,face,true)
      mask.drawImage(lettering.image,...rect)
      lettering.dispose()
    }
  }
  const foil=plate.toDataURL()
  mask.globalCompositeOperation='source-over'
  mask.drawImage(canvas,0,0)
  return {NOMAD_diffuse:canvas.toDataURL('image/jpeg',.97),NOMAD_foil:foil,NOMAD_bump:plate.toDataURL('image/jpeg',.9)}
}

function textPage(c:BookConfig,i:number){
  const texture=pageTexture({...c,pageImages:[],pageBleed:0},i,false,()=>{},768)
  const canvas=texture.image as HTMLCanvasElement
  // Move the text block away from the curved gutter, keeping the paper full bleed.
  const ctx=canvas.getContext('2d')!
  const offset=Math.round(canvas.width*.036)
  ctx.drawImage(canvas,i%2?-offset:offset,0)
  const src=canvas.toDataURL('image/jpeg',.92)
  texture.dispose()
  return src
}

async function pageImage(c:BookConfig,i:number){
  if(!c.pageImages[i])return textPage(c,i)
  const image=new Image()
  image.src=c.pageImages[i]
  await image.decode()
  const paper=document.createElement('canvas')
  // Match the unrolled leaf in the GLB after Studio's width and height scaling.
  const ratio=(15.04/22.96)*(c.width/150)/(c.height/220)
  paper.width=Math.round(Math.min(1440,1440*ratio))
  paper.height=Math.round(Math.min(1440,1440/ratio))
  const ctx=paper.getContext('2d')!
  ctx.fillStyle=c.paperColor
  ctx.fillRect(0,0,paper.width,paper.height)
  const box=pageArtBox(i,paper.width,paper.height,image.naturalWidth,image.naturalHeight)
  ctx.drawImage(image,box.x,box.y,box.w,box.h)
  return paper.toDataURL('image/jpeg',.96)
}

export function OriginalBook(props:Props){
  const host=useRef<HTMLDivElement>(null),reader=useRef<Reader|null>(null)
  const current=useRef(props)
  current.current=props
  const {config:c,view,orbit,revision}=props
  const [status,setStatus]=useState('正在加载原版书本…')
  const ready=useRef(false),pose=useRef<object|null>(null),loaded=useRef<BookConfig|null>(null)
  const [generation,setGeneration]=useState(0)
  const updating=useRef(false)
  useImperativeHandle(props.ref,()=>({
    async capture(scale,transparent,edge){
      const deadline=performance.now()+15000
      while((updating.current||!ready.current)&&performance.now()<deadline){
        if(!host.current)throw Error('项目已切换，已取消导出')
        await new Promise(resolve=>setTimeout(resolve,32))
      }
      if(updating.current)throw Error('封面更新超时')
      if(!ready.current||!reader.current)throw Error('请等待书本加载完成')
      return reader.current.studioCapture(scale,transparent,edge)
    },
    zoomReading(factor){reader.current?.studioZoom(factor)}
  }),[])
  useEffect(()=>{
    let disposed=false
    ready.current=false
    loaded.current=null
    const frame=document.createElement('iframe')
    frame.title='原版 3D 书本'
    const fail=()=>{if(!disposed){ready.current=false;setStatus('原版阅读器加载失败，请刷新重试')}}
    const start=async()=>{
      setStatus('正在加载原版书本…')
      const initial=current.current.config
      const maps=await atlas(initial)
      if(disposed)return
      const pages:string[]=[]
      for(let i=0;i<c.pageCount;i++){
        pages.push(await pageImage(initial,i))
        if(disposed)return
      }
      frame.onload=()=>{
        if(disposed)return
        const win=frame.contentWindow as Reader
        if(!win.mountStudioBook)return fail()
        win.addEventListener('error',fail)
        reader.current=win
        const {config,view,orbit,revision}=current.current
        win.studioRestore(pose.current)
        win.studioPose(view,orbit,revision)
        win.mountStudioBook({pages,maps,settings:config,thickness:c.thickness/10,stackThicknessPct:stackScale(c),index:config.pageIndex,reading:config.opening>=READ_ANGLE,
          onTurn:i=>{if(!disposed)current.current.onTurn(i)},
          onRead:open=>{if(!disposed)current.current.onRead(open)},
          onReady:()=>{if(!disposed&&!ready.current){loaded.current=initial;ready.current=true;setStatus('');setGeneration(n=>n+1)}}})
      }
      frame.src='./press/index.html?studio=1'
      host.current?.appendChild(frame)
    }
    const timer=setTimeout(()=>start().catch(fail),150)
    return ()=>{disposed=true;clearTimeout(timer);pose.current=reader.current?.studioRemember()??pose.current;reader.current=null;frame.remove()}
  },[c.pageCount,c.pageImages,c.paperColor,c.width,c.height,c.thickness,c.boardThickness,c.finish])
  useEffect(()=>{
    const win=reader.current,previous=loaded.current
    if(!win||!previous||previous===c)return
    let disposed=false
    updating.current=true
    const timer=setTimeout(async()=>{
      try{
        const maps=await atlas(c)
        if(disposed)return
        await win.studioArtwork(maps,()=>!disposed)
        if(disposed)return
        if(c.title!==previous.title&&!c.pageImages[0])win.studioFirstPage(textPage(c,0))
        loaded.current=c
        ready.current=true
        setStatus('')
      }catch{
        if(!disposed){ready.current=false;setStatus('封面更新失败，请检查图片')}
      }finally{
        if(!disposed)updating.current=false
      }
    },110)
    return ()=>{disposed=true;updating.current=false;clearTimeout(timer)}
  },[generation,c.ornament,c.title,c.coverColor,c.inkColor,c.author,c.subtitle,
     c.backText,c.spineText,c.coverImage,c.backImage,c.spineImage,c.coverZoom,c.coverX,c.coverY,c.backZoom,c.backX,c.backY,c.spineZoom,c.spineX,c.spineY])
  useEffect(()=>reader.current?.updateStudioBook?.(c.pageIndex,c.opening>=READ_ANGLE,c),[c])
  useEffect(()=>reader.current?.studioPose(view,orbit,revision),[view,orbit,revision])
  return <><div ref={host} className="original-book"/>{status&&<span className="original-status" role="status">{status}</span>}</>
}
