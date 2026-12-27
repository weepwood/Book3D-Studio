// This isolated page deliberately reads back WebGL buffers. Use it to
// verify the bytes written by the renderer, never to measure frame time.
import assert from 'node:assert/strict'
import {openBrowser,url} from './studio-browser.mjs'

function observe(){
  if(window===top||!new URLSearchParams(location.search).has('studio'))return
  const handles=new WeakMap(),uploads=[]
  const proto=WebGL2RenderingContext.prototype
  for(const method of ['bufferData','bufferSubData']){
    const upload=proto[method]
    proto[method]=function(...args){
      const result=upload.apply(this,args)
      const [target]=args,source=args[method==='bufferData'?1:2]
      if(!ArrayBuffer.isView(source))return result
      if(target!==this.ARRAY_BUFFER&&target!==this.ELEMENT_ARRAY_BUFFER)return result
      const binding=target===this.ARRAY_BUFFER?this.ARRAY_BUFFER_BINDING:this.ELEMENT_ARRAY_BUFFER_BINDING
      const handle=this.getParameter(binding)
      handles.set(source.buffer,handle)
      const count=args[4]||source.length-(args[3]||0)
      uploads.push({handle,bytes:count*source.BYTES_PER_ELEMENT})
      return result
    }
  }
  window.inspectBookBuffers=async()=>{
    const d=window.studioDriver,gl=d.store.gl.getContext()
    const saved=gl.getParameter(gl.COPY_READ_BUFFER_BINDING)
    const stats={checked:0,calls:0,bytes:0,indices:0,cover:0}
    const parts=[]
    try{
      d.book.traverseVisible(mesh=>{
        const g=mesh.geometry
        if(!g)return
        for(const [name,attr] of Object.entries({...g.attributes,index:g.index})){
          const array=attr.array,handle=handles.get(array.buffer)
          if(!handle)throw Error('无法定位显存中的 '+mesh.name+' / '+name)
          const expected=new Uint8Array(array.buffer,array.byteOffset,array.byteLength)
          const actual=new Uint8Array(array.byteLength)
          gl.bindBuffer(gl.COPY_READ_BUFFER,handle)
          gl.getBufferSubData(gl.COPY_READ_BUFFER,0,actual)
          if(!actual.every((value,i)=>value===expected[i]))throw Error(mesh.name+' / '+name+' 数据不同步')
          parts.push(actual)
          stats.checked++
          for(const entry of uploads)if(entry.handle===handle){
            stats.calls++
            stats.bytes+=entry.bytes
            if(name==='index')stats.indices+=entry.bytes
            if(mesh.name==='Studio binding')stats.cover+=entry.bytes
          }
        }
      })
    }finally{
      gl.bindBuffer(gl.COPY_READ_BUFFER,saved)
      uploads.length=0
    }
    if(!stats.checked||gl.getError()!==gl.NO_ERROR)throw Error('显存回读失败')
    const hash=await crypto.subtle.digest('SHA-256',await new Blob(parts).arrayBuffer())
    return {...stats,sha256:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')}
  }
}

async function sweep(){
  const d=window.studioDriver,m=d.motion,c=d.c
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  const results=[]
  for(const phase of ['corner','turn','reverse','packet','repeat']){
    // Exclude the first allocation or material change of each series.
    for(let i=0;i<=24;i++){
      const u=(i+1)/26
      m.sync(c.pageCount,c.pageIndex,180,c.pageDuration,true)
      if(phase==='corner'){
        m.hint(1,-1,.18*u)
        m.tick(1,.85)
      }else if(phase==='packet'){
        m.sync(c.pageCount,Math.ceil(c.pageCount/2),180,.85)
        if(!m.pause())throw Error('无法暂停整叠跳转')
        m.scrub(u,0)
      }else{
        if(!m.grab(1,-1))throw Error('无法抓取右页')
        m.scrub(phase==='repeat' ? .38 : phase==='reverse'?1-u:u,0)
      }
      d.dirty=true
      d.request()
      const deadline=performance.now()+15000
      do{
        await next()
        if(performance.now()>deadline)throw Error('绘制超时')
      }while(!d.snapshot().idle)
      const sheets=d.book.children.filter(o=>o.visible&&o.userData.span)
      if(sheets.length!==3)throw Error('活动页或纸叠不可见')
      const stats=await window.inspectBookBuffers()
      if(i)results.push({phase,step:i,...stats})
    }
  }
  return results
}

const browser=await openBrowser()
try{
  const trials=[]
  for(const config of [
    {pageCount:12,pageIndex:3},
    {pageCount:40,pageIndex:1,width:250,height:270,thickness:40,autoThickness:false,pageCurl:1,pageCorner:1},
    {pageCount:40,pageIndex:11,width:90,height:320,thickness:80,autoThickness:false,boardThickness:.8}
  ]){
    const page=await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(observe)
    await page.addInitScript(c=>{
      if(window===top)localStorage.setItem('book3d.config',JSON.stringify({version:1,opening:180,...c}))
    },config)
    await page.goto(url.href)
    await page.frameLocator('iframe').locator('canvas').first().waitFor()
    await page.locator('.original-status').waitFor({state:'hidden'})
    const frame=page.frames().find(f=>f.url().includes('studio=1'))
    await frame.waitForFunction(()=>window.studioDriver?.snapshot().idle)
    const frames=await frame.evaluate(sweep)
    assert.equal(frames.length,120)
    const unique=phase=>new Set(frames.filter(f=>f.phase===phase).map(f=>f.sha256)).size
    for(const phase of ['turn','reverse','packet','corner'])assert.equal(unique(phase),24)
    assert.equal(unique('repeat'),1)
    assert.deepEqual(errors,[])
    trials.push({config,frames})
    await page.close()
  }
  const frames=trials.flatMap(t=>t.frames)
  const phases={}
  for(const {phase,step,sha256,...stats} of frames){
    const totals=phases[phase]??={frames:0}
    totals.frames++
    for(const [key,value] of Object.entries(stats))totals[key]=(totals[key]||0)+value
  }
  console.log(JSON.stringify({browser:browser.version(),phases,trials:process.env.STUDIO_RAW==='1'?trials:undefined},null,2))
}finally{await browser.close()}
