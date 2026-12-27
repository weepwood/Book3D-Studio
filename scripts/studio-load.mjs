// One fresh browser per cold start. Collect resources after network idle,
// but time readiness on the page, independently of Playwright polling.
import assert from 'node:assert/strict'
import {openBrowser,url} from './studio-browser.mjs'

const network=process.argv.includes('--slow')?{latency:145,downloadThroughput:1_800_000}:
  process.argv.includes('--network')?{latency:75,downloadThroughput:4_000_000}:null
const viewport={width:1360,height:850}

function probe(){
  if(window===top){
    const marks=window.loadMarks={}
    const observer=new MutationObserver(()=>{
      const status=document.querySelector('.original-status')
      if(status)marks.mounted??=performance.now()
      else if(marks.mounted!==undefined){
        marks.ready=performance.now()
        observer.disconnect()
      }
    })
    observer.observe(document,{childList:true,subtree:true})
  }else if(new URLSearchParams(location.search).has('studio')){
    const marks=window.loadMarks={}
    let setup
    Object.defineProperty(window,'studioSetup',{
      configurable:true,get:()=>setup,set(fn){setup=store=>{
        marks.setup=performance.now()
        fn(store)
        const {gl,scene}=store,render=gl.render
        gl.render=function(root,camera){
          if(root===scene)marks.firstDraw??=performance.now()
          const value=render.call(this,root,camera)
          if(root===scene)marks.submitted??=performance.now()
          return value
        }
      }}
    })
  }
}

function timing(){
  const offset=performance.timeOrigin-top.performance.timeOrigin
  const marks=Object.fromEntries(Object.entries(window.loadMarks).map(([k,v])=>[k,v+offset]))
  const resources=performance.getEntriesByType('resource')
    .filter(r=>r.name.startsWith(location.origin+'/'))
    .map(r=>({path:new URL(r.name).pathname,start:r.startTime+offset,end:r.responseEnd+offset,
      transfer:r.transferSize,encoded:r.encodedBodySize}))
  return {marks,resources}
}

const browser=await openBrowser()
try{
  const page=await browser.newPage({viewport,deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
  if(network){
    const session=await page.context().newCDPSession(page)
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions',{offline:false,uploadThroughput:3_000_000,...network})
  }
  await page.addInitScript(probe)
  await page.goto(url.href)
  await page.waitForFunction(()=>window.loadMarks.ready!==undefined)
  const frame=page.frames().find(f=>f.url().includes('studio=1'))
  await frame.waitForFunction(()=>window.studioDriver?.snapshot().idle)
  await page.waitForLoadState('networkidle')
  const main=await page.evaluate(timing),reader=await frame.evaluate(timing)
  const renderer=await frame.evaluate(()=>{
    const ctx=window.studioDriver.store.gl.getContext()
    const ext=ctx.getExtension('WEBGL_debug_renderer_info')
    return ext?ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'
  })
  const resources=[...main.resources,...reader.resources].sort((a,b)=>a.start-b.start)
  const transferBytes=resources.reduce((n,r)=>n+r.transfer,0)
  const marks={...main.marks,...reader.marks}
  const {mounted,setup,firstDraw,submitted,ready}=marks
  assert.deepEqual(errors,[])
  assert.ok(mounted<=setup&&setup<=firstDraw&&firstDraw<=submitted&&submitted<=ready+1)
  console.log(JSON.stringify({browser:browser.version(),renderer,viewport,network,marks,
    previewMs:ready-mounted,transferBytes,resources:process.env.STUDIO_RAW==='1'?resources:undefined},null,2))
}finally{await browser.close()}
