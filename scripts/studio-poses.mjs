// Pose only the temporary Playwright reader. No pause/debug interface is
// added to the public application. The regular PNG path renders every pose.
import {chromium} from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'

const url=new URL(process.env.STUDIO_URL||'http://127.0.0.1:4173/')
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('仅支持本地预览')
const dir='test-results/studio-poses'
const samples=[
  {pageCount:2,pageIndex:0,title:'Field Journal',spineStyle:'square',coverColor:'#76392e',inkColor:'#ead5a5'},
  {pageCount:3,pageIndex:0,width:235,height:145,finish:'matte',title:'Modern Systems',
    coverColor:'#e5d5b7',inkColor:'#293338',roughness:.85,pageCorner:1,pageCurl:1},
  {pageCount:12,pageIndex:2},
  {pageCount:40,pageIndex:10,autoThickness:false,thickness:60,spineStyle:'square',
    title:'After the Light',coverColor:'#202b44',inkColor:'#c7d6f0',finish:'gloss',roughness:.24}
]

async function pose({mode,percent}){
  const driver=window.studioDriver,m=driver.motion,c=driver.c
  const angle=mode==='open'?percent*1.8:180
  const turning=mode!=='open'&&percent>0
  const joint=mode==='joint'
  window.studioPose(joint?'top':'perspective',false,1)
  m.sync(c.pageCount,c.pageIndex,angle,c.pageDuration,true)
  if(turning){
    if(!m.grab(1,-.92))throw Error('无法抓取右页')
    m.scrub(percent/100,0)
    if(percent===100)m.release(false,c.pageDuration,true)
  }
  driver.dirty=true
  driver.request()
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  await next()
  if(joint){
    // Keep the sewn edge centred across bindings and camera zooms.
    const camera=window.studioRemember()
    const {x,y}=driver.pivot.position
    const zoom=c.thickness>30?1.85:2.7
    const panX=(camera.panX/camera.zoom-x)*zoom
    const panY=(camera.panY/camera.zoom-y)*zoom
    window.studioRestore({...camera,zoom,panX,panY})
  }
  const png=await window.studioCapture(1,false,1600)
  const {opening,progress,settled}=driver.snapshot()
  if(Math.abs(opening-angle/180)>1e-6||
      (turning&&percent<100&&progress!==percent/100)||
      settled!==c.pageIndex+Number(turning&&percent===100))throw Error('画面未到达指定姿态')
  const src=await new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result)
    r.onerror=reject
    r.readAsDataURL(png)
  })
  return {src,opening,progress,settled}
}

const browser=await chromium.launch({
  executablePath:process.env.BOOK3D_CHROMIUM_EXECUTABLE||undefined,
  args:process.env.BOOK3D_HARDWARE_GPU==='1'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
})
try{
  const frames=[]
  for(const sample of samples){
    const page=await browser.newPage({viewport:{width:1490,height:894},deviceScaleFactor:1})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',e=>{
      if(e.type()==='error'&&/WebGL|Shader|GL_INVALID|THREE\./i.test(e.text()))errors.push(e.text())
    })
    await page.addInitScript(c=>{
      if(window===top)localStorage.setItem('book3d.config',JSON.stringify({version:1,ornament:true,opening:180,...c}))
    },sample)
    await page.goto(url.href)
    await page.frameLocator('iframe').locator('canvas').first().waitFor()
    await page.locator('.original-status').waitFor({state:'hidden'})
    const frame=page.frames().find(f=>f.url().includes('studio=1'))
    await mkdir(dir+'/'+sample.pageCount,{recursive:true})
    for(const mode of ['open','turn','joint'])for(const percent of [0,25,50,75,100]){
      const {src,...readback}=await frame.evaluate(pose,{mode,percent})
      const file=sample.pageCount+'/'+mode+'-'+percent+'.png'
      const bytes=Buffer.from(src.split(',')[1],'base64')
      if(errors.length||bytes.length<5000)throw Error(file+' '+errors.join(', '))
      await writeFile(dir+'/'+file,bytes)
      frames.push({file,mode,percent,...readback})
    }
    await page.close()
    console.log(sample.pageCount+' 页 · 15 张')
  }
  await writeFile(dir+'/poses.json',JSON.stringify({browser:browser.version(),samples,frames},null,2))
  console.log(dir)
}finally{await browser.close()}
