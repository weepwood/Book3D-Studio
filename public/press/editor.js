// This adapter is only installed in the embedded editor. All objects belong
// to the original renderer, including shadow receivers and skinned covers.
const studioEmbedded = window !== window.top && new URLSearchParams(location.search).get('studio') === '1'
if (studioEmbedded) {
  let state, config, view='perspective', orbit=false, drag
  const pose={x:0,y:0,zoom:1,panX:0,panY:0}
  const invalidate=()=>state?.invalidate()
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
      Object.assign(pose,transform)
    }
  }
  window.studioArtwork=async (maps,valid)=>{
    const decoded=await Promise.all(['diffuse','bump','foil'].map(async name=>{
      const image=new Image()
      image.src=maps['NOMAD_'+name]
      await image.decode()
      return image
    }))
    if(!valid())return
    const u=state.scene.getObjectByName('cover_1')?.material.uniforms
    if(!u?.diffuseMapCustom?.value)throw Error('封面尚未加载')
    const textures=[u.diffuseMapCustom.value,u.bumpMapCustom.value,u.foilMap.value]
    textures.forEach((texture,i)=>{
      texture.image=decoded[i]
      texture.needsUpdate=true
    })
    invalidate()
  }
  window.studioPose=(next,rotate,revision)=>{
    if(revision!==pose.revision){
      readingPose=null
      reset()
    }else if(rotate!==orbit){
      if(rotate)readingPose={...pose}
      else{
        if(readingPose)Object.assign(pose,readingPose)
        readingPose=null
      }
    }else if(next!==view)reset()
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
    window.studioParams={curl:c.pageCurl/.72,corner:c.pageCorner/.65,hover:c.pageHover/.7,
      flex:c.coverFlex/.28,coupling:c.pageCoupling/.45, bend:1+(c.coverFlex-.28)*.45}
    window.__PAGE_PHYSICS_TIME_SCALE=.85/c.pageDuration
    invalidate()
  }
  const originals=new WeakMap()
  function shape(mesh,c){
    const attr=mesh.geometry.attributes.position
    const key=[c.boardThickness,c.cornerRadius,c.spineStyle].join('/')
    let source=originals.get(attr)
    if(source?.key===key)return
    if(!source) {
      source={positions:Array.from({length:attr.count},(_,i)=>[attr.getX(i),attr.getY(i),attr.getZ(i)])}
      originals.set(attr,source)
    }
    source.key=key
    // GLB bind coordinates: x across the spine, y vertical, +z fore-edge.
    const radius=c.cornerRadius*.1
    source.positions.forEach(([x,y,z],i)=>{
      const side=Math.sign(x), ax=Math.abs(x)
      if(z>-7.5 && ax>1.35) x+=side*(c.boardThickness-2.5)*.1*clamp((ax-1.47)/.22,0,1)
      if(z<-7.55 && c.spineStyle==='square')z=-7.55+(z+7.55)*.18-.27
      const dy=Math.max(0,Math.abs(y)-11.84+radius), dz=Math.max(0,z-8.02+radius)
      const length=Math.hypot(dy,dz)
      if(dy && dz && length>radius){
        y-=Math.sign(y)*dy*(1-radius/length)
        z-=dz*(1-radius/length)
      }
      attr.setXYZ(i,x,y,z)
    })
    attr.needsUpdate=true
    // Keep the original normals for the authored bind shape.
    if(!source.normals)source.normals=mesh.geometry.attributes.normal.clone()
    if(c.boardThickness===2.5 && c.cornerRadius===1.2 && c.spineStyle==='rounded'){
      mesh.geometry.attributes.normal.copy(source.normals)
      mesh.geometry.attributes.normal.needsUpdate=true
    }else mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingSphere()
  }
  function apply(scene){
    const c=config, model=scene.getObjectByName('book')
    if(!c||!model)return
    let pivot=model
    while(pivot.parent?.parent && pivot.parent.parent!==scene)pivot=pivot.parent
    if(pivot.parent?.parent!==scene)return
    const angles={front:[0,0],back:[0,Math.PI],side:[0,-Math.PI/2],spine:[0,Math.PI/2],top:[Math.PI/2,0]}
    const fixed=angles[view]
    const rad=Math.PI/180
    pivot.rotation.set((fixed?.[0]??(c.pitch-12)*rad)+pose.x,(fixed?.[1]??(c.yaw+28)*rad)+pose.y,0,'YXZ')
    // Remove the showcase entrance in Studio. Hand the orientation back
    // to the reading rig continuously as the cover opens.
    const spread=clamp(window.studioCoverProgress?.current??0,0,1)
    if(!fixed && spread<1){
      const readingRotation=pivot.quaternion.clone()
      pivot.rotation.set((c.pitch+4)*rad+pose.x,(c.yaw+58)*rad+pose.y,3*rad,'YXZ')
      pivot.quaternion.premultiply(pivot.parent.quaternion.clone().invert())
      pivot.quaternion.slerp(readingRotation,spread*spread*(3-2*spread))
    }else if(fixed)pivot.quaternion.premultiply(pivot.parent.quaternion.clone().invert())
    // Fit a complete spread in the editor even when both inspectors are open.
    // Keep space for the overlaid toolbar and the page counter.
    const height=Math.max(1,innerHeight)
    const safeHeight=Math.max(.55,Math.min(.94,(height-155)/height/.80))
    const widthLimit=Math.max(1,innerWidth-32)/height/(.69+.35*spread)
    const fit=pose.zoom*Math.min(safeHeight,widthLimit)/Math.max(1,c.height/220,c.width/150)
    pivot.scale.set(fit*c.width/150,fit*c.height/220,fit)
    pivot.position.set(pose.panX,pose.panY+1.5+.85*(1-spread),0)
    for(const name of ['cover_1','cover_2']){
      const mesh=model.getObjectByName(name)
      if(mesh?.geometry)shape(mesh,c)
    }
    const pages=model.getObjectByName('pages2')
    if(pages){
      const inset=(c.pageInset-2.5)*.1
      pages.scale.y=1.01*(1-inset/11.45)
      pages.scale.z=1.01*(1-inset/15.6)
    }
    // The reader updates its world matrices before the editor render hook.
    // Propagate the new fit through both the cover rig and the page portal.
    pivot.parent.updateMatrixWorld(true)
    model.traverse(node=>{
      const u=node.material?.uniforms
      // The lining on the board has its own shader, separate from the moving leaf.
      const lining=u?.uPageDiffuseMap?.value
      if(lining?.image?.src?.endsWith('/images/presslogo.png')){
        lining.image=window.studioPaper
        lining.needsUpdate=true
      }
      if(u?.uBackBleedScale && u.uPageMapRepeat?.value.x===1)u.uBackBleedScale.value=c.pageBleed/.065
      if(node.name==='cover_1' && u){
        if(u.shininess)u.shininess.value=8.2*(1.68-c.roughness)*(c.finish==='gloss'?3:1)
        if(u.reflectiveness)u.reflectiveness.value=(1-c.roughness)*(c.finish==='gloss'?2:c.finish==='matte' ? .45 : 1.09)
      }
    })
  }
  window.studioSetup=store=>{
    state=store
    const {gl}=store, render=gl.render.bind(gl)
    let shadowPlane
    gl.render=(scene,camera)=>{
      if(scene!==store.scene)return render(scene,camera)
      apply(scene)
      const lights=scene.children.filter(o=>o.isDirectionalLight)
      const intensities=lights.map(o=>o.intensity)
      lights.forEach(o=>o.intensity*=config.light/3)
      if(!shadowPlane?.parent)scene.traverse(node=>{
        if(node.material?.isShadowMaterial)shadowPlane=node
      })
      const receiver=shadowPlane?.material
      const opacity=receiver?.opacity
      if(receiver)receiver.opacity*=.52
      try{return render(scene,camera)}
      finally{
        if(receiver)receiver.opacity=opacity
        lights.forEach((o,i)=>o.intensity=intensities[i])
      }
    }
  }
  window.studioCapture=async(scale,transparent,edge)=>{
    const {gl,scene,camera}=state
    if(gl.getContext().isContextLost() || !scene.getObjectByName('cover_1'))throw Error('请等待书本加载完成')
    const canvas=gl.domElement, ratio=gl.getPixelRatio()
    const size=gl.getSize(camera.position.clone())
    const longest=Math.max(canvas.width,canvas.height)
    if(!longest)throw Error('当前预览区域不可用')
    const factor=(edge?clamp(edge,256,4096):Math.min(4096,longest*scale))/longest
    const out=document.createElement('canvas')
    out.width=Math.round(canvas.width*factor)
    out.height=Math.round(canvas.height*factor)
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
  const canRotate=()=>orbit || (config?.opening<175 && config?.interaction==='orbit')
  addEventListener('contextmenu',event=>event.preventDefault())
  addEventListener('wheel',event=>{
    if(!config)return
    event.stopImmediatePropagation()
    event.preventDefault()
    window.studioZoom(Math.exp(-event.deltaY*.001))
  },{capture:true,passive:false})
  addEventListener('pointerdown',event=>{
    if(!config || (!canRotate()&&!event.button))return
    event.stopImmediatePropagation()
    event.preventDefault()
    document.body.setPointerCapture(event.pointerId)
    drag={x:event.clientX,y:event.clientY,pan:event.button!==0}
  },true)
  addEventListener('pointermove',event=>{
    if(drag){
      event.stopImmediatePropagation()
      const dx=event.clientX-drag.x,dy=event.clientY-drag.y
      if(drag.pan){pose.panX+=dx*32/innerHeight;pose.panY-=dy*32/innerHeight}
      else{pose.x+=dy*.008;pose.y+=dx*.008}
      drag.x=event.clientX;drag.y=event.clientY
      invalidate()
    }else if(config?.interaction==='hover' && config.opening<175){
      pose.x=(event.clientY/innerHeight-.5)*.45
      pose.y=(event.clientX/innerWidth-.5)*.6
      invalidate()
    }
  },true)
  document.documentElement.addEventListener('pointerleave',()=>{
    if(!drag && config?.interaction==='hover' && config.opening<175){
      pose.x=pose.y=0
      invalidate()
    }
  })
  for(const type of ['pointerup','pointercancel','blur'])addEventListener(type,ev=>{
    if(drag)ev.stopImmediatePropagation()
    drag=null
  },true)
}
