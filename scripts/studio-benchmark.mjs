import {instrument,summarize} from './studio-frame-probe.mjs'
import {openBrowser,url} from './studio-browser.mjs'

const dpr=Number(process.env.STUDIO_DPR||1)

const browser=await openBrowser()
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
    phases:summarize(frames,['closedIdle','openIdle','finalIdle']),frames:process.env.STUDIO_RAW==='1'?frames:undefined},null,2))
}finally{await browser.close()}
