// Measure a continuous pull, a pause, vertical jitter and a reversal
// on the same indexed material point used by bench:drag -- --angles.
// inputToSubmitMs ends when gl.render returns. It is not display latency.
import assert from 'node:assert/strict'
import {openBrowser,url} from './studio-browser.mjs'
import {instrument,summarize} from './studio-frame-probe.mjs'
import {installGripProbe} from './studio-grip.mjs'

const viewport={width:1360,height:850}
const dpr=Number(process.env.STUDIO_DPR||1)
const start=3,steps=36,reach=120,angles=[0,38,55]
const phases=['pickup','pull','pause','vertical','reverse','cancel']
async function measure(browser,angle,dir){
  const page=await browser.newPage({viewport,deviceScaleFactor:dpr})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(instrument,true)
    await page.addInitScript(c=>{
      if(window===top)localStorage.setItem('book3d.config',JSON.stringify(c))
    },{version:1,ornament:true,opening:180,pageIndex:start,pageDuration:.3,pageHover:0,pitch:5,yaw:angle*dir-28})
    await page.goto(url.href)
    await page.frameLocator('iframe').locator('canvas').first().waitFor()
    await page.locator('.original-status').waitFor({state:'hidden'})
    const frame=page.frames().find(f=>f.url().includes('studio=1'))
    const rect=await page.locator('iframe').boundingBox()
    const mark=label=>frame.evaluate(name=>window.studioMark(name),label)
    const settle=async()=>{
      await frame.waitForFunction(()=>window.studioDriver?.snapshot().idle)
      return frame.evaluate(()=>window.studioDriver.snapshot())
    }
    await settle()
    await frame.evaluate(installGripProbe)
    const [x,y]=await frame.evaluate(d=>window.locatePaper(d),dir)
    const move=(dx,dy=0,count=1)=>page.mouse.move(rect.x+x-dir*dx,rect.y+y+dy,{steps:count})
    await move(0)
    await settle()
    const grip=await frame.evaluate(at=>window.identifyGrip(at),[x,y])
    assert.equal(grip.face,+(dir<0))
    assert.ok(Math.abs(grip.u-.84)<.04&&Math.abs(grip.v-.5)<.01)
    await mark('pickup')
    await page.mouse.down()
    await move(8)
    const initial=await settle()
    assert.ok(initial.held)
    await mark('pull')
    await move(reach,0,steps)
    const peak=await settle()
    assert.ok(peak.held&&dir*(peak.progress-initial.progress)>0)
    await mark('pause')
    await page.waitForTimeout(350)
    await mark('vertical')
    await move(reach,16,8)
    await move(reach,0,8)
    const still=await settle()
    assert.ok(still.held)
    assert.equal(still.progress,peak.progress)
    await mark('reverse')
    await move(8,0,steps)
    const back=await settle()
    assert.ok(back.held&&Math.abs(back.progress-initial.progress)<1e-6)
    await mark('cancel')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    const end=await settle()
    assert.deepEqual([end.settled,end.target,end.held,end.progress],[start,start,false,null])
    await page.waitForTimeout(250)
    const {renderer,frames,moves}=await frame.evaluate(()=>window.studioReport())
    assert.deepEqual(errors,[])
    const summary=summarize(frames,phases)
    for(const key of ['pull','reverse']){
      assert.ok(moves[key]>0&&summary[key].inputToSubmitMs?.n,'未采集到连续的按住拖动')
    }
    assert.ok(moves.vertical>0)
    return {angle,dir,renderer,x,y,u:grip.u,v:grip.v,moves,phases:summary,frames}
  }finally{await page.close()}
}

const browser=await openBrowser()
try{
  const trials=[]
  for(const angle of angles)for(const dir of [1,-1])trials.push(await measure(browser,angle,dir))
  const all=trials.flatMap(t=>t.frames.filter(f=>phases.includes(f.phase)))
  const moves=Object.fromEntries(phases.map(key=>[key,trials.reduce((n,t)=>n+(t.moves[key]||0),0)]))
  console.log(JSON.stringify({browser:browser.version(),renderer:trials[0].renderer,viewport,dpr,steps,reach,moves,
    phases:summarize(all,phases),trials:process.env.STUDIO_RAW==='1'?trials:undefined},null,2))
}finally{await browser.close()}
