import assert from 'node:assert/strict'

const strokes=[8,12,16,64,112]

// Capture the grip before the reader handles pointerup. Waiting for a
// frame between move and release would turn the flick into a slow drag.
export function observeRelease(){
  if(window===top)return
  let start
  window.addEventListener('pointerdown',e=>{
    start=e
    window.releaseProbe=undefined
  },true)
  window.addEventListener('pointerup',e=>{
    const turn=window.studioDriver?.motion.turn
    if(!start||!turn?.held)return
    window.releaseProbe={type:e.pointerType,delta:e.clientX-start.clientX,
      elapsed:e.timeStamp-start.timeStamp,progress:turn.p,speed:turn.velocity}
  },true)
}

export async function releaseTrial({page,frame,rect,ix,iy,dir,start,idle,touch}){
  const x=rect.x+ix,y=rect.y+iy,results=[]
  const session=touch&&await page.context().newCDPSession(page)
  if(touch)await session.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
  const point=(type,x)=>session.send('Input.dispatchTouchEvent',{
    type,touchPoints:x===undefined?[]:[{x,y,id:0}]
  })
  for(const distance of strokes){
    if(touch){
      await point('touchStart',x)
      await point('touchMove',x-dir*distance)
      await point('touchEnd')
    }else{
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x-dir*distance,y)
      await page.mouse.up()
    }
    await idle()
    const [probe,snap]=await frame.evaluate(()=>[window.releaseProbe,window.studioDriver.snapshot()])
    assert.equal(probe?.type,touch?'touch':'mouse','未抓住纸页')
    assert.ok(Math.abs(probe.delta+dir*distance)<.01,'实际行程与输入不一致')
    assert.deepEqual([snap.settled,snap.progress,snap.held],[snap.target,null,false])
    results.push({distance,...probe,end:snap.settled})
    if(snap.settled===start)continue
    assert.equal(snap.settled,start+dir)
    await page.keyboard.press(dir===1?'ArrowLeft':'ArrowRight')
    await idle()
    assert.equal(await frame.evaluate(()=>window.studioDriver.snapshot().settled),start)
  }
  return results
}

export function releaseSummary(trials,touch){
  const turns=strokes.map((distance,i)=>({
    distance,attempts:trials.length,
    changed:trials.filter(t=>t.strokes[i].end!==t.start).length
  }))
  return {input:touch?'touch':'mouse',viewports:trials.filter(t=>t.dir===1&&t.zoom===1).map(t=>t.viewport),turns}
}
