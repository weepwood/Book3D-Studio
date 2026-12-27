import {StudioDriver} from './bound/driver'
import type {Kit} from './bound/runtime'
import {stackScale} from '../core/binding'
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from 'react'
import type {BookConfig} from '../core/schema'
import {READ_ANGLE} from '../core/pages'
import {cover} from '../core/book'

export type ReaderControls={
  capture:(scale:number,transparent:boolean,edge?:number)=>Promise<Blob>
  zoomReading:(factor:number)=>void
}
type Props={ref:Ref<ReaderControls>,config:BookConfig,view:string,orbit:boolean,revision:number,
  onSettle:(i:number)=>void,onTurn:(i:number)=>void,onRead:(open:boolean)=>void}
type Reader=Window & {
  mountStudioBook:(options:{
    createDriver:(kit:Kit)=>StudioDriver,maps:Record<string,string>,thickness:number,stackThicknessPct:number,index:number,reading:boolean,settings:BookConfig,
  })=>void
  updateStudioBook?:(index:number,reading:boolean,settings:BookConfig)=>void
  studioRemember:()=>object
  studioRestore:(pose:object|null)=>void
  studioArtwork:(maps:Artwork)=>void
  studioConfigure:(c:BookConfig)=>void
  studioDriver?:StudioDriver
  studioTransform:()=>{view:string,orbit:boolean,pose:{x:number,y:number,panX:number,panY:number,zoom:number}}
  studioPose:(view:string,orbit:boolean,revision:number)=>void
  studioCapture:ReaderControls['capture']
  studioZoom:ReaderControls['zoomReading']
}

type Artwork={diffuse:HTMLCanvasElement,foil:HTMLCanvasElement}
const loading='正在加载 3D 书本…'

// Only the original model loader needs URLs. Subsequent edits pass the
// canvas to the resident textures directly, without a JPEG round trip.
async function urls({diffuse,foil}:Artwork){
  const encode=(surface:HTMLCanvasElement,format:string)=>new Promise<Blob>((resolve,reject)=>
    surface.toBlob(blob=>blob?resolve(blob):reject(Error('封面纹理生成失败')),format,.97))
  const [color,mask]=await Promise.all([encode(diffuse,'image/jpeg'),encode(foil,'image/png')])
  return {NOMAD_diffuse:URL.createObjectURL(color),NOMAD_bump:URL.createObjectURL(color),NOMAD_foil:URL.createObjectURL(mask)}
}

// Preserve the authored shader's atlas layout and upper lining strip.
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
      const lettering=cover(config,face,'foil')
      mask.drawImage(lettering.image,...rect)
      lettering.dispose()
    }
  }
  return {diffuse:canvas,foil:plate}
}

export function OriginalBook(props:Props){
  const host=useRef<HTMLDivElement>(null),reader=useRef<Reader|null>(null)
  const current=useRef(props)
  current.current=props
  const {config:c,view,orbit,revision}=props
  const [status,setStatus]=useState(loading)
  const [retry,reload]=useState(0)
  const failed=useRef(false)
  const cloth=c.finish==='cloth'
  const ready=useRef(false),pose=useRef<object|null>(null),loaded=useRef<BookConfig|null>(null)
  const [generation,setGeneration]=useState(0)
  const updating=useRef(false)
  useImperativeHandle(props.ref,()=>({
    async capture(scale,transparent,edge){
      const deadline=performance.now()+15000
      if(failed.current)throw Error('请先重试预览')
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
    ready.current=failed.current=false
    loaded.current=null
    const frame=document.createElement('iframe')
    frame.title='原版 3D 书本'
    let resources:Record<string,string>|undefined
    const release=()=>{
      if(resources)Object.values(resources).forEach(url=>URL.revokeObjectURL(url))
      resources=undefined
    }
    const failure=(text:string)=>{
      if(disposed)return
      failed.current=true
      ready.current=false
      setStatus(text)
    }
    const fail=()=>failure('3D 书本加载失败')
    const deadline=setTimeout(fail,30000)
    const start=async()=>{
      if(disposed)return
      setStatus(loading)
      const initial=current.current.config
      const pageReady=new Promise<void>((resolve,reject)=>{
        frame.onload=()=>resolve()
        frame.onerror=reject
      })
      frame.src='./press/index.html?studio=1'
      host.current?.appendChild(frame)
      const [art]=await Promise.all([atlas(initial),pageReady])
      if(disposed)return
      resources=await urls(art)
      if(disposed){release();return}
      const win=frame.contentWindow as Reader
      if(!win.mountStudioBook)return fail()
      win.addEventListener('error',fail)
      reader.current=win
      const {config,view,orbit,revision}=current.current
      win.studioRestore(pose.current)
      win.studioPose(view,orbit,revision)
      win.studioConfigure(config)
      const callbacks={
        onTurn:(i:number)=>{if(!disposed)current.current.onTurn(i)},
        onSettle:(i:number)=>{if(!disposed)current.current.onSettle(i)},
        onRead:(open:boolean)=>{if(!disposed)current.current.onRead(open)},
        onFailure:failure,
        onReady:()=>{
          if(disposed||ready.current)return
          clearTimeout(deadline)
          loaded.current=initial
          failed.current=false
          ready.current=true
          setStatus('')
          setGeneration(n=>n+1)
        }
      }
      win.mountStudioBook({maps:resources,settings:config,thickness:config.thickness/10,stackThicknessPct:stackScale(config),
        index:config.pageIndex,reading:config.opening>=READ_ANGLE,createDriver:kit=>new StudioDriver(win,kit,config,callbacks)})
    }
    // Defer only until React has completed its mounting/cleanup cycle.
    queueMicrotask(()=>start().catch(fail))
    return ()=>{
      disposed=true
      clearTimeout(deadline)
      reader.current?.studioDriver?.dispose()
      pose.current=reader.current?.studioRemember()??pose.current
      reader.current=null
      frame.remove()
      release()
    }
  },[cloth,retry])
  useEffect(()=>{
    const win=reader.current,previous=loaded.current
    if(!win||!previous||previous===c)return
    let disposed=false
    updating.current=true
    const timer=setTimeout(async()=>{
      try{
        const maps=await atlas(c)
        if(disposed)return
        win.studioArtwork(maps)
        loaded.current=c
        if(!failed.current){ready.current=true;setStatus('')}
      }catch{
        if(!disposed){ready.current=false;failed.current=true;setStatus('封面更新失败，请检查图片')}
      }finally{
        if(!disposed)updating.current=false
      }
    },110)
    return ()=>{disposed=true;updating.current=false;clearTimeout(timer)}
  },[generation,c.width,c.height,c.thickness,c.ornament,c.title,c.coverColor,c.inkColor,c.author,c.subtitle,
     c.backText,c.spineText,c.coverImage,c.backImage,c.spineImage,c.coverZoom,c.coverX,c.coverY,c.backZoom,c.backX,c.backY,c.spineZoom,c.spineX,c.spineY])
  useEffect(()=>reader.current?.updateStudioBook?.(c.pageIndex,c.opening>=READ_ANGLE,c),[c])
  useEffect(()=>reader.current?.studioPose(view,orbit,revision),[view,orbit,revision])
  return <><div ref={host} className="original-book"/>{status&&<span className="original-status" role="status">{status}
    {status!==loading&&<button onClick={()=>reload(n=>n+1)}>重试预览</button>}</span>}</>
}
