import {installReceiver} from './receiver'
import {installInput,type Host} from './input'
import {alignCamera,fitBook,gripProjection,measureViewport,orientBook,placeBook,tableZ,zoomView} from './framing'
import type * as T from 'three'
import type {BookConfig} from '../../core/schema'
import {bindingSection,smooth} from '../../core/bound/section'
import {LeafMotion} from '../../core/bound/motion'
import {blockRows,blockSlot} from '../../core/bound/block'
import {createCover} from './cover'
import {paperMesh} from './paper'
import {PageCache} from './textures'
import {MotionResolution} from './resolution'
import type {Kit,Store} from './runtime'

type Events={onRead:(read:boolean)=>void,onTurn:(index:number)=>void,onReady:()=>void,onSettle:(index:number)=>void,onFailure:(message:string)=>void}
const views:Record<string,[number,number]>={front:[0,0],back:[0,Math.PI],side:[0,-Math.PI/2],spine:[0,Math.PI/2],top:[Math.PI/2,0]}

export class StudioDriver{
  private store?:Store
  private clock=0
  private animation=0
  private complete=false
  private stopped=false
  private ready=false
  private lost=false
  private visibleIndex=-1
  private observer?:ResizeObserver
  private cover?:ReturnType<typeof createCover>
  private pivot:T.Group
  private book:T.Group
  private blocks:ReturnType<typeof paperMesh>[]=[]
  private cache:PageCache
  private receiver?:ReturnType<typeof installReceiver>
  private floor?:T.Mesh<T.BufferGeometry,T.ShadowMaterial>
  private lights:{light:T.DirectionalLight,intensity:number}[]=[]
  private input?:ReturnType<typeof installInput>
  private viewport:ReturnType<typeof measureViewport>
  private motion:LeafMotion
  private resolution:MotionResolution
  private progress={current:0}
  private dirty=true
  private reduced:MediaQueryList
  private afterDraw=new Set<(error?:Error)=>void>()

  constructor(private host:Host,private kit:Kit,private c:BookConfig,private events:Events){
    this.viewport=measureViewport(host)
    this.motion=new LeafMotion(c.pageCount,c.pageIndex,c.opening)
    this.resolution=new MotionResolution(new kit.Vector2())
    this.reduced=host.matchMedia('(prefers-reduced-motion: reduce)')
    this.pivot=new kit.Group()
    this.book=new kit.Group()
    this.pivot.add(this.book)
    this.pivot.name='Studio'
    this.cache=new PageCache(kit,c,()=>{this.dirty=true;this.request()},texture=>{
      if(!this.stopped&&!this.lost&&!this.motion.busy&&!this.motion.turn&&!host.document.hidden)
        this.store?.gl.initTexture(texture)
    })
    Object.assign(host,{studioCoverProgress:this.progress})
  }
  setup(store:Store){
    if(this.stopped)return
    this.store=store
    const canvas=store.gl.domElement
    canvas.addEventListener('webglcontextlost',this.contextLost)
    canvas.addEventListener('webglcontextrestored',this.contextRestored)
    this.observer=new ResizeObserver(this.resize)
    this.observer.observe(canvas)
    this.host.document.addEventListener('visibilitychange',this.visibility)
    this.reduced.addEventListener('change',this.motionPreference)
    const projectGrip=()=>{
      const {view,orbit,pose}=this.host.studioTransform()
      const rotation=this.pivot.matrix.clone().makeRotationFromEuler(this.pivot.rotation)
      return gripProjection(this.viewport,rotation,!views[view]&&!orbit,pose)
    }
    this.input=installInput(this.host,this.kit,store,this.book,this.motion,()=>this.c,this.reduced,this.events,projectGrip,(geometry=true)=>{
      if(geometry)this.dirty=true
      this.request()
    })
    this.host.addEventListener('resize',this.resize)
    this.request()
  }
  private contextLost=(event:Event)=>{
    event.preventDefault()
    this.lost=true;this.ready=false
    this.input?.cancel()
    this.finishCaptures(Error('图形环境已中断'))
    this.events.onFailure('图形环境已中断，正在等待恢复')
  }
  private contextRestored=()=>{
    this.lost=false
    this.clock=0
    this.dirty=true
    this.request()
  }
  private visibility=()=>{
    this.clock=0
    if(!this.host.document.hidden)this.request()
  }
  private motionPreference=()=>{
    this.input?.cancel()
    this.sync(this.c)
  }
  loaded(){this.complete=true;this.request()}
  zoom(factor:number){
    zoomView(this.host.studioTransform().pose,factor,this.host)
    this.request()
  }
  cancel(){this.input?.cancel()}
  sync(c:BookConfig){
    if(c.opening!==this.c.opening)this.resize()
    if(c.width!==this.c.width||c.height!==this.c.height||c.thickness!==this.c.thickness||
      c.pageCount!==this.c.pageCount||c.interaction!==this.c.interaction||
      c.pageIndex!==this.c.pageIndex||c.opening!==this.c.opening)this.input?.supersede()
    this.c=c
    this.motion.sync(c.pageCount,c.pageIndex,c.opening,c.pageDuration,this.reduced.matches)
    this.cache.update(c)
    this.dirty=true
    this.request()
  }
  private resize=()=>{
    this.viewport=measureViewport(this.host)
    this.request()
  }
  request=()=>{
    if(!this.store||this.stopped||this.lost||this.host.document.hidden)return
    // Begin travel when the gesture or command arrives. Waiting until the
    // first idle-to-active frame would submit the resting pose again.
    if(!this.clock&&this.ready&&this.motion.busy)this.clock=this.host.performance.now()
    if(this.animation)return
    this.animation=this.host.requestAnimationFrame(this.onFrame)
  }
  // A frame's shared vsync timestamp can predate the input that woke us.
  // Sample the same clock as request() when the callback actually runs.
  private onFrame=()=>this.frame(this.host.performance.now())
  private build(){
    const {scene}=this.store!
    const model=scene.getObjectByName('book')
    if(!model?.getObjectByName('cover_1'))return
    let container=model
    while(container.parent&&container.parent!==scene)container=container.parent
    container.visible=false
    this.cover=createCover(this.kit,model)
    this.book.add(this.cover.root)
    this.blocks=blockRows.map(n=>paperMesh(this.kit,n))
    this.blocks.forEach(block=>this.book.add(block.mesh))
    scene.add(this.pivot)
    scene.traverse(obj=>{
      // The demo eases this highlight into place during loading. In a
      // demand-driven viewer the last loading frame is arbitrary, so pin
      // its distance on the same ray before submitting the first image.
      if((obj as T.SpotLight).isSpotLight)obj.position.set(18,4.05,7.5)
      const light=obj as T.DirectionalLight
      if(light.isDirectionalLight){
        if(light.castShadow){
          light.target.position.set(0,0,tableZ)
          light.target.updateMatrixWorld()
          light.position.set(-16,20,tableZ+48)
          const shadow=light.shadow
          Object.assign(shadow.camera,{left:-25,right:25,top:25,bottom:-25,near:1,far:115})
          shadow.camera.updateProjectionMatrix()
          shadow.bias=-.00026
          shadow.normalBias=.013
          shadow.radius=8
        }
        this.lights.push({light,intensity:light.intensity})
      }
      const m=(obj as T.Mesh).material as T.ShadowMaterial
      if(m?.isShadowMaterial){
        this.floor=obj as T.Mesh<T.BufferGeometry,T.ShadowMaterial>
        this.receiver=installReceiver(this.floor,this.pivot)
      }
    })
  }
  private frame=(time:number)=>{
    this.animation=0
    if(this.stopped||!this.store||this.lost||this.host.document.hidden)return
    if(this.ready&&!this.afterDraw.size&&this.motion.travelling&&this.resolution.defer(time)){
      this.request()
      return
    }
    try{this.draw(time,this.store)}
    catch(error){
      this.ready=false
      const message=error instanceof Error&&error.message==='内页贴图加载失败'?error.message:'3D 预览中断'
      this.finishCaptures(Error(message))
      this.events.onFailure(message)
      console.error(error)
    }
  }
  private draw(time:number,{gl,scene,camera,advance}:Store){
    if(!this.cover){
      // Run the component's initial loader and uniform updates without
      // compiling a second book and shadow rig behind the editor.
      const render=gl.render
      gl.render=()=>{}
      try{advance(time/1000,true)}
      finally{gl.render=render}
      if(this.complete)this.build()
      if(!this.cover){this.request();return}
    }
    const dt=this.clock?Math.max(0,time-this.clock)*.001:0
    this.motion.stepFrame(dt,this.c.pageDuration,this.resolution.constrained)
    this.clock=this.motion.busy?time:0
    const b=bindingSection(this.c,this.motion.opening,this.motion.split)
    if(this.dirty||dt||this.motion.busy){
      const spans=this.motion.spans(this.c.pageCoupling)
      if(!this.cache.prepare(spans)){
        // Keep the last complete frame. Decoding will wake the driver,
        // with a fresh animation clock so it cannot skip the whole turn.
        this.dirty=true
        this.clock=0
        return
      }
      this.cover.apply(b,this.c)
      for(const block of this.blocks)block.mesh.visible=false
      spans.forEach((span,i)=>{
        this.blocks[blockSlot(i,spans.length)].apply(b,span,this.cache)
      })
      if(!this.motion.busy&&!this.motion.turn&&(this.motion.opening===0||this.motion.opening===1))
        this.cache.warm(this.motion.settled,!this.motion.opening,this.motion.settled<this.visibleIndex)
      this.dirty=false
    }
    for(const {light,intensity} of this.lights)light.intensity=intensity*this.c.light/3
    const {view,pose,orbit}=this.host.studioTransform()
    const fixed=views[view]
    orientBook(this.pivot.rotation,this.c,this.motion.opening,pose,fixed)
    const viewport=this.viewport
    alignCamera(camera,viewport.width,viewport.height,pose.zoom)
    this.pivot.scale.setScalar(1)
    this.pivot.updateMatrix()
    const sheets=this.blocks.filter(block=>block.mesh.visible).map(block=>block.mesh.geometry.attributes.position.array)
    const fit=fitBook(b,viewport,this.pivot.matrix,!fixed&&!orbit,sheets)
    placeBook(this.pivot,fit,pose)
    if(this.floor?.parent){
      // Rest the shadow receiver a little behind the furthest corner. In
      // perspective its incline follows the book, keeping it close to the
      // spine without cutting across the jacket on an orbit or a zoom.
      this.pivot.updateMatrix()
      this.receiver?.(b)
      const plane=this.floor.parent
      const angle=this.pivot.rotation
      plane.rotation.set(fixed?0:Math.max(-.32,Math.min(.32,angle.x*.95)),
        fixed?0:Math.max(-.56,Math.min(.56,angle.y*.94)),0,'YXZ')
      plane.updateMatrix()
      const n=plane.matrix.elements,matrix=this.pivot.matrix.elements
      const axis=(j:number)=>n[8]*matrix[j]+n[9]*matrix[j+1]+n[10]*matrix[j+2]
      const x=axis(0),y=axis(4),z=axis(8)
      // As a book turns edge-on its projected shadow on a screen-aligned
      // floor can dwarf the actual cut edge. Fade just that receiver,
      // leaving the moving sheet's own shadow on the book intact.
      const face=Math.abs(matrix[10])/this.pivot.scale.x
      this.floor.material.opacity=.185*smooth((face-.055)/.74)
      this.floor.visible=this.floor.material.opacity>0
      let low=0
      const support=(obj:T.Object3D)=>{
        const pos=(obj as T.Mesh).geometry.attributes.position.array
        for(let i=0;i<pos.length;i+=3){
          low=Math.min(low,pos[i]*x+pos[i+1]*y+pos[i+2]*z)
        }
      }
      support(this.cover.root.children[0])
      for(const block of this.blocks)if(block.mesh.visible)support(block.mesh)
      const {x:px,y:py}=this.pivot.position
      plane.position.set(px,py,tableZ+(low-.38)/n[10])
    }
    this.resolution.apply(gl,time,dt,this.motion.travelling)
    const start=this.ready?0:this.host.performance.now()
    gl.render(scene,camera)
    if(!this.ready)this.resolution.firstDraw(this.host.performance.now()-start)
    this.progress.current=this.motion.opening
    if(this.visibleIndex!==this.motion.settled){
      this.visibleIndex=this.motion.settled
      this.events.onSettle(this.visibleIndex)
    }
    if(!this.ready){this.ready=true;this.events.onReady()}
    this.finishCaptures()
    if(this.motion.busy)this.request()
  }
  // Read on demand by the Studio regression harness. No sampling or GPU
  // queries run on the normal render path.
  snapshot(){
    const {motion,store}=this
    const info=store?.gl.info
    return {
      opening:this.progress.current,settled:this.visibleIndex,target:motion.target,
      held:!!motion.turn?.held,progress:motion.turn?.p??null,
      idle:!this.animation&&!motion.busy&&!this.dirty,
      leaves:motion.leaves,width:this.c.width,frame:info?.render.frame??0,
      triangles:info?.render.triangles??0,calls:info?.render.calls??0,
      textures:info?.memory.textures??0,geometries:info?.memory.geometries??0
    }
  }
  private finishCaptures(error?:Error){
    for(const done of this.afterDraw)done(error)
  }
  async prepareExport(){
    if(this.stopped||this.lost||!this.ready)throw Error('请先恢复 3D 预览')
    if(this.cache.flush())this.dirty=true
    if(this.dirty||this.animation){
      if(this.host.document.hidden)throw Error('请返回工作台后导出')
      await new Promise<void>((resolve,reject)=>{
        const finish=(error?:Error)=>{
          clearTimeout(timeout)
          this.afterDraw.delete(finish)
          if(error)reject(error)
          else resolve()
        }
        const timeout=setTimeout(()=>finish(Error('内页或画面更新超时')),15000)
        this.afterDraw.add(finish)
        this.request()
      })
    }
    if(this.stopped)throw Error('项目已切换，已取消导出')
    return this.resolution.original(this.store!.gl)
  }
  dispose(){
    this.stopped=true
    this.finishCaptures(Error('项目已切换，已取消导出'))
    if(this.animation)this.host.cancelAnimationFrame(this.animation)
    this.host.removeEventListener('resize',this.resize)
    this.observer?.disconnect()
    this.store?.gl.domElement.removeEventListener('webglcontextlost',this.contextLost)
    this.store?.gl.domElement.removeEventListener('webglcontextrestored',this.contextRestored)
    this.host.document.removeEventListener('visibilitychange',this.visibility)
    this.reduced.removeEventListener('change',this.motionPreference)
    this.input?.dispose()
    this.pivot.removeFromParent()
    this.cache.clear()
    for(const b of this.blocks)b.dispose()
    this.cover?.dispose()
  }
}
