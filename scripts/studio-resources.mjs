// Long-running diagnostics, isolated from the user's profile and the live
// renderer. Run scenarios in sequence so an idle project cannot mask work
// from a different viewport. These counts are not a measure of VRAM.
import {openBrowser,url} from './studio-browser.mjs'

const raw=process.env.STUDIO_RAW==='1'
const requested=process.argv.slice(2)
const scenarios=['projects','art','sample']
if(requested.some(name=>!scenarios.includes(name)))throw Error('可选检查为 projects、art、sample')

function configure(kind){
  if(self!==top)return
  const cfg={version:1,pageCount:40,ornament:true,pageDuration:.3}
  if(kind==='projects'){
    Object.assign(cfg,{opening:180,pageIndex:9,autoThickness:false,thickness:60})
    window.resourcesSeen=[]
  }
  if(kind==='art'){
    const canvas=document.createElement('canvas')
    canvas.width=680
    canvas.height=920
    const ctx=canvas.getContext('2d')
    cfg.pageImages=Array.from({length:40},(_,i)=>{
      ctx.fillStyle='hsl('+Math.round(i*9)+' 70% 61%)'
      ctx.fillRect(0,0,680,920)
      ctx.fillStyle='white'
      ctx.font='bold 136px sans-serif'
      ctx.fillText(String(i+1).padStart(2,'0'),200,450)
      return canvas.toDataURL('image/webp',.85)
    })
  }
  localStorage.setItem('book3d.config',JSON.stringify(cfg))
}

const button=(page,name)=>page.getByRole('button',{name,exact:true})
const ready=page=>page.locator('.original-status').waitFor({state:'hidden',timeout:45000})

async function projects(page){
  // Compare retained DOM and JS objects at matched poses. An explicit GC is
  // a test checkpoint, never part of application behaviour or input timings.
  const session=await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  await page.locator('.left').getByRole('button',{name:/项目/}).click()
  const checkpoints=[]
  for(let i=0;i<=20;i++){
    if(i)await button(page,i===1?'新建':i%2?'未命名书籍':'我的书籍').click()
    await page.waitForFunction(i=>{
      const state=document.querySelector('iframe')?.contentWindow?.studioDriver?.snapshot()
      return state?.idle&&state.frame&&state.settled===(i%2?0:9)&&state.leaves===(i%2?8:22)
    },i,{timeout:45000})
    await ready(page)
    await page.waitForTimeout(285)
    const current=await page.evaluate(()=>{
      const frames=document.querySelectorAll('iframe')
      if(frames.length!==1)throw Error('工作台存在多个阅读器')
      const driver=frames[0].contentWindow.studioDriver
      window.resourcesSeen.push([new WeakRef(frames[0]),new WeakRef(driver),new WeakRef(driver.store.gl)])
      const {geometries,textures}=driver.snapshot()
      return {geometries,textures,faces:driver.cache.entries.size}
    })
    if(i%5)continue
    await session.send('HeapProfiler.collectGarbage')
    await page.waitForTimeout(120)
    await session.send('HeapProfiler.collectGarbage')
    const [iframes,drivers,renderers]=await page.evaluate(()=>[0,1,2].map(slot=>
      window.resourcesSeen.filter(refs=>refs[slot].deref()).length))
    const {metrics}=await session.send('Performance.getMetrics')
    const used=metrics.find(m=>m.name==='JSHeapUsedSize').value
    const {documents,nodes,jsEventListeners}=await session.send('Memory.getDOMCounters')
    checkpoints.push({switches:i,iframes,drivers,renderers,documents,nodes,jsEventListeners,
      jsHeapMiB:+(used/1048576).toFixed(2),current})
  }
  return {switches:20,checkpoints}
}

function monitor(kind){
  const driver=window.studioDriver,gl=driver.store.gl,ctx=gl.getContext()
  const debug=ctx.getExtension('WEBGL_debug_renderer_info')
  const renderer=debug?ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL):'unknown'
  if(driver.c.pageImages.length!==(kind==='art'?40:0))throw Error('测试图片未正确加载')
  const peak={textures:0,geometries:0,faces:0}
  const uploads={inFrame:0,outsideFrame:0}
  const points=[]
  let inside=false,frames=0
  const sample=()=>{
    const {textures,geometries}=gl.info.memory
    const faces=driver.cache.entries.size
    peak.textures=Math.max(peak.textures,textures)
    peak.geometries=Math.max(peak.geometries,geometries)
    peak.faces=Math.max(peak.faces,faces)
    return {textures,geometries,faces}
  }
  const frame=driver.frame
  driver.frame=time=>{
    inside=true
    try{frame(time)}finally{inside=false;frames++;sample()}
  }
  for(const name of ['texImage2D','texSubImage2D']){
    const apply=ctx[name].bind(ctx)
    ctx[name]=(...args)=>{
      // Ignore the cover, blank stock, edge tile and render targets.
      const source=args.find(a=>a?.tagName==='CANVAS')
      if(source&&Array.from(driver.cache.entries).some(([page,entry])=>page>=0&&entry.texture.image===source))
        uploads[inside?'inFrame':'outsideFrame']++
      const result=apply(...args)
      if(source)sample()
      return result
    }
  }
  window.recordResources=()=>points.push({...sample(),frames,uploads:{...uploads},index:driver.snapshot().settled})
  window.resourceReport=()=>({renderer,peak,uploads,frames,points})
}

async function turns(page,kind){
  const frame=page.frames().find(f=>f.url().includes('studio=1'))
  await frame.evaluate(monitor,kind)
  async function step(name,index){
    await button(page,name).click()
    await frame.waitForFunction(i=>{
      const s=window.studioDriver.snapshot()
      return s.opening===1&&s.idle&&s.settled===i&&s.target===i
    },index,{timeout:30000})
    await page.waitForTimeout(110)
    await frame.evaluate(()=>window.recordResources())
  }
  await page.waitForTimeout(1000)
  await step('打开书籍',0)
  for(let cycle=0;cycle<2;cycle++){
    for(let i=1;i<=20;i++)await step('下一页',i)
    for(let i=19;i>=0;i--)await step('上一页',i)
    await page.waitForTimeout(800)
  }
  const {points,...report}=await frame.evaluate(()=>window.resourceReport())
  if(!report.frames||!(report.uploads.inFrame||report.uploads.outsideFrame))
    throw Error('未完整记录绘制和纸面纹理上传')
  return {...report,turns:points.length-1,points:raw?points:undefined}
}

const browser=await openBrowser()
try{
  const result={browser:browser.version()}
  for(const kind of requested.length?new Set(requested):scenarios){
    const page=await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1,reducedMotion:'no-preference'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',msg=>{
      if(/too many active WebGL|context lost|GL_INVALID/i.test(msg.text()))errors.push(msg.text())
    })
    await page.addInitScript(configure,kind)
    await page.goto(url.href)
    await page.frameLocator('iframe').locator('canvas').first().waitFor({timeout:45000})
    await ready(page)
    result[kind]=kind==='projects'?await projects(page):await turns(page,kind)
    if(errors.length)throw Error(errors.join(', '))
    await page.close()
    console.error('已完成 '+kind)
  }
  console.log(JSON.stringify(result,null,2))
}finally{await browser.close()}
