// Cold cover -> open and immediately request a page -> one keyboard turn.
// Keep input, scene submission and visible page-number timings separate.
// All timestamps are on the top-level document's monotonic clock.
import assert from 'node:assert/strict'
import {openBrowser,url} from './studio-browser.mjs'

function install(delays){
  if(top===window){
    const stamps=window.openingStamps={}
    addEventListener('click',e=>{
      const button=e.target.closest('button')
      if(button?.classList.contains('book-toggle'))stamps.open=performance.now()
      if(button?.getAttribute('aria-label')==='下一页')stamps.next=performance.now()
    },true)
    const observer=new MutationObserver(()=>{
      const count=document.querySelector('.page-counter')?.textContent
      if(count?.startsWith('2–3 /'))stamps.second??=performance.now()
      if(count?.startsWith('4–5 /')){
        stamps.third=performance.now()
        observer.disconnect()
      }
    })
    observer.observe(document,{childList:true,characterData:true,subtree:true})
    return
  }
  if(!new URLSearchParams(location.search).has('studio'))return
  if(delays){
    // Delay only automatic motion in the reader. Leave toolbar clicks,
    // asset decoding, and idle polling on the browser's own clock.
    let n=0
    const schedule=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=callback=>schedule(t=>{
      const wait=window.studioDriver?.motion.travelling?delays[n++%delays.length]:0
      if(wait)setTimeout(()=>callback(t),wait)
      else callback(t)
    })
  }
  const samples=[]
  const now=()=>parent.performance.now()
  addEventListener('keydown',e=>{
    if(e.key==='ArrowRight')parent.openingStamps.key=now()
  },true)
  let setup
  Object.defineProperty(window,'studioSetup',{
    configurable:true,get:()=>setup,
    set(fn){setup=store=>{
      fn(store)
      const {gl,scene}=store
      const ctx=gl.getContext(),ext=ctx.getExtension('WEBGL_debug_renderer_info')
      const renderer=ext?ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'
      window.openingTrace={renderer,samples}
      const render=gl.render.bind(gl)
      gl.render=(root,camera)=>{
        if(root!==scene)return render(root,camera)
        const start=now()
        const result=render(root,camera)
        const end=now(),ratio=gl.getPixelRatio()
        // The driver publishes opening and settled just after render().
        queueMicrotask(()=>{
          const {opening,progress,settled,target}=window.studioDriver.snapshot()
          samples.push({start,end,ratio,opening,progress,settled,target})
        })
        return result
      }
    }}
  })
}

const viewport={width:1280,height:800}
const injectedDelaysMs=process.argv.includes('--stalls')?[220,210,0,0,0,0,0,0,0,90,0,0,0]:null
const browser=await openBrowser()
try{
  const page=await browser.newPage({viewport,deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(install,injectedDelaysMs)
  await page.goto(url.href)
  const reader=page.frameLocator('iframe[title="原版 3D 书本"]')
  await reader.locator('canvas').first().waitFor()
  await page.locator('.original-status').waitFor({state:'hidden'})
  const counter=page.locator('.page-counter')
  await page.locator('.book-toggle').click()
  await page.locator('.viewport-bottom [aria-label="下一页"]').click()
  await counter.filter({hasText:'2–3 / 12'}).waitFor()
  await reader.locator('body').press('ArrowRight')
  await counter.filter({hasText:'4–5 / 12'}).waitFor()
  const frame=page.frames().find(f=>f.url().includes('studio=1'))
  await frame.waitForFunction(()=>window.studioDriver.snapshot().idle)
  const {renderer,samples}=await frame.evaluate(()=>window.openingTrace)
  const stamps=await page.evaluate(()=>window.openingStamps)
  const {open,next,second,key,third}=stamps
  assert.deepEqual(errors,[])
  assert.ok(open<=next&&next<=second&&second<=key&&key<=third)
  const turns=[next,key].map((stamp,i)=>{
    const number=[second,third][i]
    const frames=samples.filter(f=>f.start>=stamp&&f.start<=number)
    const drawn=frames.filter(f=>f.progress!==null)
    const middle=drawn.filter(f=>f.progress>=.05&&f.progress<=.95)
    const final=frames.find(f=>f.settled===i+1)
    assert.ok(drawn.every(f=>f.opening===1&&f.settled===i))
    assert.ok(middle.length&&final,'跳过翻页或未到达指定跨页')
    assert.equal(final.ratio,samples[0].ratio)
    return {input:i?'keyboard':'button',frames:drawn.length,middleFrames:middle.length,
      inputToFivePercentMs:middle[0].end-stamp,inputToLastSubmitMs:final.end-stamp,
      inputToCounterMs:number-stamp}
  })
  console.log(JSON.stringify({browser:browser.version(),renderer,viewport,injectedDelaysMs,stamps,
    firstRenderMs:samples[0].end-samples[0].start,openToNextMs:next-open,
    openToSecondMs:second-open,openToThirdMs:third-open,turns,
    samples:process.env.STUDIO_RAW==='1'?samples:undefined},null,2))
}finally{await browser.close()}
