// Probe only the temporary Playwright page. The production reader never
// polls GPU timers, wraps requestAnimationFrame or logs individual frames.
import {chromium} from '@playwright/test'

const url=new URL(process.env.STUDIO_URL||'http://127.0.0.1:4173/')
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('仅支持本地预览')
const dpr=Number(process.env.STUDIO_DPR||1)
const hardware=process.env.BOOK3D_HARDWARE_GPU==='1'

function instrument(){
  if(window===top||!new URLSearchParams(location.search).has('studio'))return
  let frameStart,setup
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
    let phase='load',last=0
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
        const {triangles,calls}=gl.info.render
        frames.push(Object.assign(frame,{renderMs:done-now,triangles,calls,textures:gl.info.memory.textures}))
      }
    }
    window.studioMark=name=>{collect();phase=name;last=0}
    window.studioReport=()=>{
      collect()
      return {renderer:info?ctx.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown',frames}
    }
  }
}

function summarize(frames){
  const phases={}
  for(const phase of new Set(frames.map(f=>f.phase))){
    const data=frames.filter(f=>f.phase===phase)
    const result={frames:data.length}
    for(const key of ['callbackMs','renderMs','gpuMs','intervalMs','triangles','calls','textures','width','height']){
      const samples=data.map(f=>f[key]).filter(Number.isFinite).sort((a,b)=>a-b)
      if(!samples.length)continue
      const percentile=p=>+samples[Math.floor((samples.length-1)*p)].toFixed(2)
      result[key]={n:samples.length,p50:percentile(.5),p95:percentile(.95)}
    }
    phases[phase]=result
  }
  for(const phase of ['closedIdle','openIdle','finalIdle'])phases[phase]??={frames:0}
  return phases
}

const browser=await chromium.launch({
  executablePath:process.env.BOOK3D_CHROMIUM_EXECUTABLE||undefined,
  args:hardware?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
})
try{
  const page=await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:dpr})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(instrument)
  const start=performance.now()
  await page.goto(url.href)
  await page.frameLocator('iframe').locator('canvas').first().waitFor()
  await page.locator('.original-status').waitFor({state:'hidden'})
  const readyMs=Math.round(performance.now()-start)
  const frame=page.frames().find(f=>f.url().includes('studio=1'))
  const mark=name=>frame.evaluate(value=>window.studioMark(value),name)
  const button=name=>page.getByRole('button',{name,exact:true}).click()
  const wait=ms=>page.waitForTimeout(ms)
  await wait(2500)
  await mark('closedIdle');await wait(1600)
  await mark('open');await button('打开书籍')
  await frame.waitForFunction(()=>window.studioCoverProgress.current===1)
  await wait(2100)
  await mark('openIdle');await wait(1800)
  await mark('single');await button('下一页');await wait(1450)
  await mark('series')
  for(let i=0;i<4;i++){await button('下一页');await wait(230)}
  await wait(2300)
  await mark('reverse')
  for(let i=0;i<4;i++){await button('上一页');await wait(180)}
  await wait(2600)
  await mark('finalIdle');await wait(1650)
  const {frames,renderer}=await frame.evaluate(()=>window.studioReport())
  if(errors.length||!frames.some(f=>f.phase==='single'&&f.triangles))throw Error(errors.join(', ')||'未记录到翻页')
  const first=frames.find(f=>f.triangles>1000)
  const origin=await frame.evaluate(()=>performance.timeOrigin-parent.performance.timeOrigin)
  const firstDrawStartMs=first?Math.round(origin+first.at):null
  console.log(JSON.stringify({browser:browser.version(),renderer,dpr,readyMs,firstDrawStartMs,
    phases:summarize(frames),frames:process.env.STUDIO_RAW==='1'?frames:undefined},null,2))
}finally{await browser.close()}
