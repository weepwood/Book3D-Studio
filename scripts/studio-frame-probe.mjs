// Probe only the temporary Playwright page. The production reader never
// polls GPU timers, wraps requestAnimationFrame or logs individual frames.
export function instrument(trackPointer=false){
  if(window===top||!new URLSearchParams(location.search).has('studio'))return
  let frameStart,setup,inputAt,phase='load'
  const moves={}
  if(trackPointer){
    // Capture before the reader's listener. The browser may coalesce
    // events. Attribute each render to its most recent captured move.
    window.addEventListener('pointermove',event=>{
      if(!event.buttons)return
      inputAt=performance.now()
      moves[phase]=(moves[phase]||0)+1
    },true)
  }
  const schedule=window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame=callback=>schedule(time=>{
    frameStart=performance.now()
    try{callback(time)}finally{frameStart=undefined}
  })
  Object.defineProperty(window,'studioSetup',{
    configurable:true,
    get:()=>setup,
    set(fn){setup=store=>{fn(store);observe(store)}}
  })
  function observe({gl,scene}){
    const ctx=gl.getContext()
    const info=ctx.getExtension('WEBGL_debug_renderer_info')
    const timer=ctx.getExtension('EXT_disjoint_timer_query_webgl2')
    const render=gl.render.bind(gl)
    const pending=[],frames=[]
    let last=0
    function collect(){
      if(!pending.length)return
      if(ctx.getParameter(timer.GPU_DISJOINT_EXT)){
        for(const {query} of pending)ctx.deleteQuery(query)
        pending.length=0
        return
      }
      while(pending.length&&ctx.getQueryParameter(pending[0].query,ctx.QUERY_RESULT_AVAILABLE)){
        const {query,frame}=pending.shift()
        frame.gpuMs=ctx.getQueryParameter(query,ctx.QUERY_RESULT)/1e6
        ctx.deleteQuery(query)
      }
    }
    gl.render=(root,camera)=>{
      if(root!==scene)return render(root,camera)
      collect()
      const now=performance.now()
      const frame={phase,at:now,intervalMs:last?now-last:null,width:ctx.drawingBufferWidth,height:ctx.drawingBufferHeight}
      last=now
      const query=timer&&pending.length<16&&ctx.createQuery()
      if(query)ctx.beginQuery(timer.TIME_ELAPSED_EXT,query)
      try{return render(root,camera)}
      finally{
        const done=performance.now()
        if(query){ctx.endQuery(timer.TIME_ELAPSED_EXT);pending.push({query,frame})}
        if(frameStart!==undefined)frame.callbackMs=done-frameStart
        if(inputAt!==undefined){
          frame.inputToSubmitMs=done-inputAt
          inputAt=undefined
        }
        const {triangles,calls}=gl.info.render
        frames.push(Object.assign(frame,{renderMs:done-now,triangles,calls,textures:gl.info.memory.textures}))
      }
    }
    window.studioMark=name=>{collect();phase=name;last=0;inputAt=undefined}
    window.studioReport=()=>{
      collect()
      return {renderer:info?ctx.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown',frames,moves}
    }
  }
}

export function summarize(frames,expected=[]){
  const phases={}
  for(const phase of new Set(frames.map(f=>f.phase))){
    const data=frames.filter(f=>f.phase===phase)
    const result={frames:data.length}
    for(const key of ['callbackMs','renderMs','gpuMs','intervalMs','inputToSubmitMs','triangles','calls','textures','width','height']){
      const samples=data.map(f=>f[key]).filter(Number.isFinite).sort((a,b)=>a-b)
      if(!samples.length)continue
      const percentile=p=>+samples[Math.floor((samples.length-1)*p)].toFixed(2)
      result[key]={n:samples.length,p50:percentile(.5),p95:percentile(.95)}
    }
    phases[phase]=result
  }
  for(const phase of expected)phases[phase]??={frames:0}
  return phases
}
