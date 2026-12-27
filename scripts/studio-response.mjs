// Measure scene submissions. Optionally observe a WebGL fence on the
// first changed frame after idle. Neither measures screen presentation.
import {openBrowser,url} from './studio-browser.mjs'

const wake=process.argv.includes('--wake')
function instrument({reading,wake}){
  if(window===top){
    if(reading)localStorage.setItem('book3d.config',JSON.stringify({
      version:1,ornament:true,pageDuration:.35,pageCount:40,opening:180
    }))
    return
  }
  if(!new URLSearchParams(location.search).has('studio'))return
  let setup,first,renderer
  const turns=[]
  window.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft')turns.push({key:e.key,start:performance.now(),frames:[]})
  },true)
  Object.defineProperty(window,'studioSetup',{
    configurable:true,
    get:()=>setup,
    set(fn){setup=store=>{
      fn(store)
      const {gl,scene}=store,ctx=gl.getContext()
      const ext=ctx.getExtension('WEBGL_debug_renderer_info')
      renderer=ext?ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'
      function observeFence(turn,end){
        const sync=ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE,0)
        if(!sync)throw Error('无法创建 WebGL2 同步对象')
        // Poll in later tasks. A zero timeout avoids a synchronous wait
        // on the render path. The result includes browser scheduling time.
        let lastPendingMs=null,checks=0
        const poll=()=>{
          const state=ctx.clientWaitSync(sync,0,0)
          const now=performance.now()
          checks++
          if(state===ctx.TIMEOUT_EXPIRED&&now-end<2000){
            lastPendingMs=now-end
            setTimeout(poll,1)
            return
          }
          ctx.deleteSync(sync)
          if(state!==ctx.ALREADY_SIGNALED&&state!==ctx.CONDITION_SATISFIED)throw Error('WebGL2 同步检查失败或超时')
          turn.fence={fromInputMs:now-turn.start,afterSubmitMs:now-end,lastPendingMs,checks}
        }
        setTimeout(poll,1)
      }
      const render=gl.render.bind(gl)
      gl.render=(root,camera)=>{
        if(root!==scene)return render(root,camera)
        const start=performance.now()
        const result=render(root,camera)
        const end=performance.now()
        if(!first&&gl.info.render.triangles>1000){
          const offset=performance.timeOrigin-parent.performance.timeOrigin
          first={drawStartMs:start+offset,submitMs:end+offset}
        }
        const turn=turns.at(-1)
        if(turn&&!turn.finished){
          const {progress,held}=window.studioDriver.snapshot()
          if(progress!==null){
            const p=turn.key==='ArrowRight'?progress:1-progress
            if(wake&&p>0&&!turn.frames.some(f=>f.p>0))observeFence(turn,end)
            turn.frames.push({ms:end-turn.start,p})
          }else if(turn.frames.length&&!held){
            // The visible page number is committed just AFTER gl.render
            // returns. The caller checks that index once the driver idles.
            turn.frames.push({ms:end-turn.start,p:1})
            turn.finished=true
          }
        }
        return result
      }
    }}
  })
  window.studioInputReport=()=>({first,renderer,turns})
}

const round=n=>+n.toFixed(2)
function describe(values){
  const a=values.slice().sort((a,b)=>a-b)
  const q=p=>round(a[Math.floor(p*(a.length-1))])
  return {n:a.length,p50:q(.5),p95:q(.95),max:q(1)}
}
function summarize(turns){
  const missing=turns.findIndex(t=>!t.finished||t.frames.length<2)
  if(turns.length!==16||missing!==-1)throw Error('翻页样本不完整，收到 '+turns.length+' 次输入，首个缺帧序号 '+(missing+1))
  const first=p=>turns.map(t=>t.frames.find(f=>f.p>p).ms)
  const gaps=turns.map(t=>Math.max(...t.frames.slice(1).map((f,i)=>f.ms-t.frames[i].ms)))
  if(wake&&turns.some(t=>!Number.isFinite(t.fence?.fromInputMs)))throw Error('未收齐静置后首帧同步结果')
  return {
    ...(wake?{
      idleWaitMs:1800,
      fenceObservedFromInputMs:describe(turns.map(t=>t.fence.fromInputMs)),
      fenceObservedAfterSubmitMs:describe(turns.map(t=>t.fence.afterSubmitMs))
    }:{}),
    firstMovementMs:describe(first(0)),
    pastOnePercentMs:describe(first(.01)),
    maximumFrameGapMs:describe(gaps),
    firstTurnMaxGapMs:round(gaps[0]),
    repeatedRestPose:turns.filter(t=>t.frames[0].p===0).length,
    turns:process.env.STUDIO_RAW==='1'?turns:undefined
  }
}

async function measure(reading){
  const browser=await openBrowser()
  try{
    const errors=[]
    const page=await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1,reducedMotion:'no-preference'})
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(instrument,{reading,wake})
    await page.goto(url.href)
    await page.frameLocator('iframe').locator('canvas').first().waitFor()
    await page.waitForFunction(()=>!document.querySelector('.original-status'))
    const readyMs=await page.evaluate(()=>performance.now())
    const frame=page.frames().find(f=>f.url().includes('studio=1'))
    if(reading){
      if(!wake)await page.waitForTimeout(550)
      for(let i=0;i<16;i++){
        if(wake)await page.waitForTimeout(1800)
        await frame.locator('body').press(i<10?'ArrowRight':'ArrowLeft')
        await frame.waitForFunction(index=>{
          const s=window.studioDriver.snapshot()
          return s.idle&&s.settled===index&&s.target===index
        },i<10?i+1:19-i)
        if(!wake)await page.waitForTimeout(170)
      }
      if(wake)await frame.waitForFunction(()=>window.studioInputReport().turns.every(t=>t.fence),null,{timeout:3000})
    }
    const {first,renderer,turns}=await frame.evaluate(()=>window.studioInputReport())
    if(!first||errors.length)throw Error(errors.join(', ')||'未记录到首帧')
    return {browser:browser.version(),renderer,readyMs:round(readyMs),drawStartMs:round(first.drawStartMs),
      submitMs:round(first.submitMs),...(reading?summarize(turns):{})}
  }finally{await browser.close()}
}

console.log(JSON.stringify({closed:await measure(false),reading:await measure(true)},null,2))
