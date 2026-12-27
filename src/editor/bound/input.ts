import type * as T from 'three'
import type {BookConfig} from '../../core/schema'
import {READ_ANGLE} from '../../core/binding'
import {grabPath,gripWidth,releaseSpeed} from '../../core/bound/grab'
import type {LeafMotion} from '../../core/bound/motion'
import {smooth,type Span} from '../../core/bound/section'
import {panUnit,zoomView,type gripProjection} from './framing'
import type {Kit,Store} from './runtime'

type Pose={x:number,y:number,panX:number,panY:number,zoom:number}
export type Host=Window & {
  studioTransform:()=>{view:string,orbit:boolean,pose:Pose}
}
type Events={onTurn:(index:number)=>void,onRead:(read:boolean)=>void}
type Hit={side:number,grip:number,u:number,moving?:boolean,contact?:{row:number,back:boolean}}
type Point={x:number,y:number}
type Press={
  start:Point,last:Point,time:number,id:number
  mode:'rotate'|'pan'|'read'|'cover'
  hit:Hit
  path?:(dx:number)=>number
  moved:boolean
  initial:number
  unit:number
  paused:boolean
}
export function installInput(host:Host,kit:Kit,store:Store,book:T.Group,motion:LeafMotion,
  config:()=>BookConfig,reduced:MediaQueryList,events:Events,
  projectGrip:()=>ReturnType<typeof gripProjection>,request:(geometry?:boolean)=>void){
  host.document.body.tabIndex=0
  const {camera}=store,ray=new kit.Raycaster(),mouse=new kit.Vector2()
  const pointers=new Map<number,Point>()
  const pose=host.studioTransform().pose
  const orbit=()=>host.studioTransform().orbit
  const reading=()=>config().opening>=READ_ANGLE
  const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
  const midpoint=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
  let press:Press|undefined,pinch:{length:number,center:Point,unit:number}|undefined
  let hover=0,hoverPoint:Point|undefined
  function pick(p:Point){
    mouse.set(p.x/host.innerWidth*2-1,1-p.y/host.innerHeight*2)
    ray.setFromCamera(mouse,camera)
    const meshes=book.children.filter(node=>node.visible)
    return ray.intersectObjects(meshes,true)[0]
  }
  function hitTest(p:Point):Hit|undefined{
    // The jacket occludes the text block from the back. Filtering for
    // paper before the raycast would let clicks penetrate the boards.
    const hit=pick(p)
    if(!hit)return
    const span=hit.object.userData.span as Span|undefined
    if(!span)return reading()?undefined:{side:0,grip:0,u:1}
    const local=hit.object.worldToLocal(hit.point)
    const face=hit.face?.materialIndex
    const u=hit.uv&&face!==2?(face?1-hit.uv.x:hit.uv.x):1
    const grip=Math.min(1,Math.max(-1,20*local.y/config().height))
    const row=hit.uv&&face!==2?2*hit.uv.y-1:grip
    // Grip sets the twist relative to the board. The material coordinate
    // belongs to the narrower trimmed paper and must track its actual UV.
    const contact={row,back:face===2?span.progress>.5:face===1}
    return {side:span.progress>.5?-1:1,grip,u,moving:!!span.drag,contact}
  }
  function clearHover(){
    if(hover)host.cancelAnimationFrame(hover)
    hover=0
    hoverPoint=undefined
    motion.hint(0,0,0)
    host.document.body.style.cursor=''
    if(motion.busy)request()
  }
  function showHover(){
    hover=0
    if(!hoverPoint||press||pinch||orbit()||motion.turn)return
    const c=config()
    if(!reading()){
      if(c.interaction==='hover'&&!reduced.matches){
        pose.x=(hoverPoint.y/host.innerHeight-.5)*.45
        pose.y=(hoverPoint.x/host.innerWidth-.5)*.6
        request(false)
      }else host.document.body.style.cursor=c.interaction==='orbit'?'grab':hitTest(hoverPoint)?'pointer':''
      return
    }
    const hit=hitTest(hoverPoint)
    host.document.body.style.cursor=hit?'grab':''
    if(!hit||reduced.matches){clearHover();return}
    const amount=c.pageHover*.18*smooth((hit.u-.53)/.44)*(.48+.52*Math.abs(hit.grip))
    motion.hint(hit.side,hit.grip,amount)
    if(motion.busy)request()
  }
  const ignore=(e:Event)=>{e.stopImmediatePropagation();if(e.cancelable)e.preventDefault()}
  const wheel=(e:WheelEvent)=>{
    ignore(e)
    const point={x:e.clientX,y:e.clientY}
    const z=pick(point)?.point.z
    const pixels=e.deltaMode===1?16:e.deltaMode===2?host.innerHeight:1
    zoomView(pose,Math.exp(-e.deltaY*.001*pixels),host,z===undefined?undefined:
      {before:point,after:point,unit:panUnit(host.innerHeight,z)})
    request(false)
  }
  function finish(cancel:boolean,time:number,superseded=false){
    const p=press
    if(!p)return
    press=undefined
    host.document.body.style.cursor=''
    const c=config()
    if(p.mode==='read'){
      if(p.path&&motion.turn?.held){
        if(time-p.time>90)motion.turn.velocity=0
        // Only a fresh pickup starts on a stack. Preserve the release
        // behaviour of a moving page caught partway through its turn.
        else if(!p.paused)motion.turn.velocity=releaseSpeed(p.last.x-p.start.x,motion.turn.velocity)
        const index=motion.release(cancel,c.pageDuration,reduced.matches)
        if(!superseded&&index!==c.pageIndex)events.onTurn(index)
        request()
      }else if(p.paused){
        motion.resume()
        request()
      }else{
        clearHover()
        if(!cancel&&!p.moved){
          const index=motion.target+p.hit.side
          if(index<0||index>motion.leaves-2)events.onRead(false)
          else events.onTurn(index)
        }
      }
    }else if(p.mode==='cover'){
      if(!cancel&&(!p.moved||motion.opening>.44))events.onRead(true)
      else if(p.moved&&!superseded){motion.sync(c.pageCount,c.pageIndex,c.opening,c.pageDuration,reduced.matches);request()}
    }
  }
  function reset(superseded:boolean){
    finish(true,0,superseded)
    clearHover()
    pointers.clear()
    pinch=undefined
  }
  const cancel=()=>reset(false)
  function down(e:PointerEvent){
    ignore(e)
    if(e.button>2)return
    const point={x:e.clientX,y:e.clientY}
    host.document.body.focus({preventScroll:true})
    host.document.body.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,point)
    if(pointers.size===2){
      finish(true,e.timeStamp)
      clearHover()
      const [a,b]=[...pointers.values()]
      const center=midpoint(a,b)
      pinch={center,length:Math.max(1,distance(a,b)),unit:panUnit(host.innerHeight,pick(center)?.point.z)}
      return
    }
    if(pointers.size!==1||press)return
    const c=config(),rotate=orbit()||(!reading()&&c.interaction==='orbit')
    const mode=e.button?'pan':rotate?'rotate':reading()?'read':'cover'
    if(mode==='cover'&&c.interaction!=='click')return
    const hit:Hit|undefined=mode==='pan'||mode==='rotate'?{side:0,u:0,grip:0}:hitTest(point)
    if(!hit)return
    const unit=mode==='pan'?panUnit(host.innerHeight,pick(point)?.point.z):0
    const paused=mode==='read'&&!!hit.moving&&motion.pause()
    press={id:e.pointerId,start:point,last:point,hit,time:e.timeStamp,mode,moved:false,initial:motion.opening,unit,paused}
    host.document.body.style.cursor='grabbing'
    if(mode==='read')motion.holdCorner(hit.side,hit.grip)
    if(paused||motion.busy)request()
  }
  function move(e:PointerEvent){
    ignore(e)
    const point={x:e.clientX,y:e.clientY}
    if(pointers.has(e.pointerId))pointers.set(e.pointerId,point)
    if(pinch&&pointers.size===2){
      const [a,b]=[...pointers.values()]
      const center=midpoint(a,b),length=Math.max(1,distance(a,b))
      zoomView(pose,length/pinch.length,host,{before:pinch.center,after:center,unit:pinch.unit})
      request(false)
      pinch.center=center
      pinch.length=length
      return
    }
    const p=press
    if(!p){
      if(!pointers.size&&e.pointerType!=='touch'){
        hoverPoint=point
        if(!hover)hover=host.requestAnimationFrame(showHover)
      }
      return
    }
    if(e.pointerId!==p.id)return
    const dx=point.x-p.start.x
    if(!p.moved&&distance(p.start,point)<4)return
    p.moved=true
    let redraw=true
    if(p.mode==='read'){
      const first=!p.path
      if(!p.path){
        if(Math.abs(dx)<4||!motion.grab(p.hit.side,p.hit.grip))return
        p.path=grabPath(config(),motion,p.hit.u,projectGrip(),gripWidth(host.innerWidth),p.hit.contact)
      }
      const progress=p.path(dx)
      const last=motion.turn!
      // Vertical jitter or continued motion beyond a stop changes release
      // velocity and timing, but only a different pose needs another draw.
      redraw=first||progress!==last.p
      const speed=(progress-last.p)*1000/Math.max(8,e.timeStamp-p.time)
      motion.scrub(progress,Math.max(-4,Math.min(4,last.velocity*.35+speed*.65)))
    }else if(p.mode==='cover'){
      motion.moveCover(p.initial-dx/Math.max(110,host.innerWidth*.45))
    }else if(p.mode==='pan')zoomView(pose,1,host,{before:p.last,after:point,unit:p.unit})
    else{
      pose.x+=(point.y-p.last.y)*.008
      pose.y+=(point.x-p.last.x)*.008
    }
    p.last=point;p.time=e.timeStamp
    if(redraw)request(p.mode==='cover'||p.mode==='read')
  }
  function up(e:PointerEvent){
    ignore(e)
    pointers.delete(e.pointerId)
    if(pointers.size<2)pinch=undefined
    if(press?.id===e.pointerId)finish(e.type!=='pointerup',e.timeStamp)
  }
  function leave(){
    if(press)return
    clearHover()
    if(!reading()&&config().interaction==='hover'){
      pose.x=pose.y=0
      request(false)
    }
  }
  function key(e:KeyboardEvent){
    if(e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return
    if(e.key==='Escape'){
      ignore(e)
      if(press)cancel()
      else events.onRead(false)
      return
    }
    if(!reading())return
    const values:Record<string,number>={ArrowLeft:motion.target-1,ArrowRight:motion.target+1,Home:0,End:motion.leaves-2}
    if(Object.hasOwn(values,e.key)){
      ignore(e);cancel()
      events.onTurn(Math.min(motion.leaves-2,Math.max(0,values[e.key])))
    }
  }
  const hidden=()=>{if(host.document.hidden)cancel()}
  const remove:(()=>void)[]=[]
  function listen<K extends keyof WindowEventMap>(type:K,fn:(e:WindowEventMap[K])=>void){
    host.addEventListener(type,fn,{capture:true,passive:false})
    remove.push(()=>host.removeEventListener(type,fn,true))
  }
  listen('pointerdown',down);listen('pointermove',move);listen('pointerup',up)
  listen('pointercancel',up);listen('lostpointercapture',up)
  listen('wheel',wheel);listen('keydown',key);listen('contextmenu',ignore);listen('blur',cancel)
  host.document.documentElement.addEventListener('pointerleave',leave)
  host.document.addEventListener('visibilitychange',hidden)
  // A later toolbar/history command owns the new page index. Releasing
  // the old grip must not write its rollback target back into React.
  return {cancel,supersede:()=>reset(true),dispose(){
    remove.forEach(fn=>fn())
    host.document.documentElement.removeEventListener('pointerleave',leave)
    host.document.removeEventListener('visibilitychange',hidden)
    if(hover)host.cancelAnimationFrame(hover)
  }}
}
