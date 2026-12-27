// Same-origin bridge for the embedded Studio. The standalone viewer owns
// its camera, page controller, textures and frame loop independently.
const studioEmbedded = window !== window.top && new URLSearchParams(location.search).get('studio') === '1'
if (studioEmbedded) {
  let state, config, view='perspective', orbit=false
  const pose={x:0,y:0,zoom:1,panX:0,panY:0}
  const invalidate=()=>window.studioDriver?.request()
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
  const reset=()=>Object.assign(pose,{x:0,y:0,zoom:1,panX:0,panY:0})
  let readingPose=null
  window.studioRemember=()=>({...pose,view,orbit,readingPose})
  window.studioRestore=value=>{
    if(value){
      view=value.view
      orbit=value.orbit
      const {view:_,orbit:__,readingPose:saved,...transform}=value
      readingPose=saved
      Object.assign(pose,transform);invalidate()
    }
  }
  window.studioArtwork=({diffuse,foil})=>{
    const u=state.scene.getObjectByName('cover_1')?.material.uniforms
    if(!u?.diffuseMapCustom?.value)throw Error('封面尚未加载')
    for(const [texture,image] of [[u.diffuseMapCustom.value,diffuse],[u.bumpMapCustom.value,diffuse],[u.foilMap.value,foil]]){
      texture.image=image
      texture.needsUpdate=true
    }
    invalidate()
  }
  window.studioPose=(next,rotate,revision)=>{
    if(revision!==pose.revision){
      window.studioDriver?.cancel()
      readingPose=null
      reset()
    }else if(rotate!==orbit){
      if(rotate)readingPose={...pose}
      else{
        if(readingPose)Object.assign(pose,readingPose)
        readingPose=null
      }
    }else if(next!==view)reset()
    if(rotate!==orbit||next!==view)window.studioDriver?.cancel()
    view=next
    orbit=rotate
    pose.revision=revision
    invalidate()
  }
  window.studioZoom=factor=>{
    pose.zoom=clamp(pose.zoom*factor,.4,4)
    invalidate()
  }
  window.studioConfigure=c=>{
    if(config?.interaction==='hover' && (c.interaction!=='hover'||c.opening>=175)){
      pose.x=pose.y=0
    }
    config=c
    invalidate()
  }
  window.studioSetup=store=>{
    state=store
    window.studioDriver.setup(store)
  }
  window.updateStudioBook=(index,read,c)=>{
    window.studioConfigure(c)
    window.studioDriver.sync(c)
  }
  window.studioTransform=()=>({pose,view,orbit})
  window.studioCapture=async(scale,transparent,edge)=>{
    const native=await window.studioDriver.prepareExport()
    const {gl,scene,camera}=state
    if(gl.getContext().isContextLost() || !scene.getObjectByName('cover_1'))throw Error('请等待书本加载完成')
    const canvas=gl.domElement, ratio=gl.getPixelRatio()
    const size=gl.getSize(camera.position.clone())
    const width=Math.floor(size.x*native),height=Math.floor(size.y*native)
    const longest=Math.max(width,height)
    if(!longest)throw Error('当前预览区域不可用')
    const factor=(edge?clamp(edge,256,4096):Math.min(4096,longest*scale))/longest
    const out=document.createElement('canvas')
    out.width=Math.round(width*factor)
    out.height=Math.round(height*factor)
    const ctx=out.getContext('2d'), shadows=[]
    if(!ctx)throw Error('图片尺寸超出可用内存，请降低导出分辨率')
    try{
      if(transparent)scene.traverse(o=>{if(o.visible&&o.material?.isShadowMaterial){shadows.push(o);o.visible=false}})
      else{ctx.fillStyle=config.background;ctx.fillRect(0,0,out.width,out.height)}
      gl.setDrawingBufferSize(out.width,out.height,1)
      gl.render(scene,camera)
      ctx.drawImage(canvas,0,0)
    }finally{
      shadows.forEach(o=>o.visible=true)
      gl.setDrawingBufferSize(size.x,size.y,ratio)
      gl.render(scene,camera)
      invalidate()
    }
    return new Promise((resolve,reject)=>out.toBlob(blob=>blob?resolve(blob):reject(Error('PNG 编码失败')),'image/png'))
  }
}
