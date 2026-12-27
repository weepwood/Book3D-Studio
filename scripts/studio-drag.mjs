// Drive real pointer events. Follow the originally touched UV on the
// indexed rendering surface, independently of the gesture predictor.
import assert from 'node:assert/strict'
import {openBrowser,url} from './studio-browser.mjs'
import {observeRelease,releaseTrial,releaseSummary} from './studio-release.mjs'

const cases={
  standard:[{},.70,.5],
  album:[{pageCount:40,thickness:60,autoThickness:false},.71,.5],
  wide:[{pageCount:40,width:250,height:120,thickness:8,autoThickness:false,pageCurl:1,pageCorner:1},.78,.5],
  thick:[{pageCount:40,width:90,height:120,thickness:80,boardThickness:.8,autoThickness:false,pageCurl:1,pageCorner:1},.69,.38],
  short:[{pageCount:2,thickness:60,autoThickness:false,pageCurl:1,pageCorner:1},.76,.34],
  angle:[{yaw:10,pitch:5},.73,.5]
}
const hover=process.argv.includes('--hover')
const release=process.argv.includes('--release')
const touch=process.argv.includes('--touch')
if(hover&&release||touch&&!release)throw Error('请分别运行 --hover、--release 或 --release --touch')
const raised={pageHover:1,pageCorner:1}
const corners={
  lower:[{},.82,.735],
  upper:[{},.81,.28],
  edge:[raised,.825,.75],
  album:[{...cases.album[0],...raised},.745,.69],
  short:[{pageCount:2,thickness:60,autoThickness:false,...raised},.78,.712],
  angle:[{...cases.angle[0],...raised},.707,.71]
}
const viewport={width:1360,height:850}
const portions=[.04,.08,.16,.22,.30,.38,.45,.52,.61,.72,.82,.90]

function identify([x,y]){
  const d=window.studioDriver,k=d.kit,ray=new k.Raycaster()
  ray.setFromCamera(new k.Vector2(2*x/innerWidth-1,1-2*y/innerHeight),d.store.camera)
  const hit=ray.intersectObjects(d.book.children.filter(n=>n.visible),true)[0]
  if(!hit?.object.userData.span||hit.face.materialIndex===2)throw Error('起点未命中纸面')
  const {x:u,y:v}=hit.uv,face=hit.face.materialIndex
  // Static and moving stacks have different topology. Locate the triangle
  // in the moving face, including its mirrored U on a backward turn.
  function locate(geometry){
    const {index,attributes:{uv},groups}=geometry
    const {start,count}=groups[face]
    for(let i=start;i<start+count;i+=3){
      const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)]
      const [a,b,c]=ids
      const x=uv.getX(a),y=uv.getY(a),bx=uv.getX(b)-x,by=uv.getY(b)-y
      const cx=uv.getX(c)-x,cy=uv.getY(c)-y,area=bx*cy-by*cx
      if(!area)continue
      const p=((u-x)*cy-(v-y)*cx)/area,q=(bx*(v-y)-by*(u-x))/area
      if(Math.min(1-p-q,p,q)>=-1e-6)return {ids,weights:[1-p-q,p,q]}
    }
    throw Error('在翻动的纸页上找不到抓取点')
  }
  const edge=face?'hi':'lo',layer=hit.object.userData.span[edge]
  const samples=new Map()
  window.sampleHold=async(corner=false)=>{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    const {progress,held,frame}=d.snapshot()
    const mesh=d.book.children.find(o=>{
      const span=o.userData.span
      return o.visible&&span&&(corner?span[edge]===layer:span.drag)
    })
    if(!mesh||(!corner&&!held))return {progress,held}
    if(!samples.has(mesh))samples.set(mesh,locate(mesh.geometry))
    const {ids,weights}=samples.get(mesh)
    const position=mesh.geometry.attributes.position
    const point=new k.Vector3(),vertex=new k.Vector3()
    ids.forEach((id,i)=>point.addScaledVector(vertex.fromBufferAttribute(position,id),weights[i]))
    point.applyMatrix4(mesh.matrixWorld).project(d.store.camera)
    return {progress,held,frame,x:(point.x+1)*innerWidth*.5,y:(1-point.y)*innerHeight*.5}
  }
  const {width,height,thickness,pageCount}=d.c
  const gl=d.store.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
  return {u:face?1-u:u,v,face,zoom:window.studioRemember().zoom,w:innerWidth,h:innerHeight,
    c:{width,height,thickness,pageCount},start:d.snapshot().settled,
    renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'}
}

async function drag(frame,move,ix,dir,width){
  const samples=[]
  let last=+(dir<0)
  for(const t of portions){
    const target=ix-Math.round(2*(ix-width/2)*t)
    await move(target)
    const {held,progress,x}=await frame.evaluate(()=>window.sampleHold())
    assert.ok(held&&Number.isFinite(progress))
    assert.ok(dir*(progress-last)>=-1e-6,'单向移动时进度倒退')
    last=progress
    if(x===undefined){
      assert.equal(progress,+(dir>0),'活动纸页提前消失')
      continue
    }
    assert.ok(Number.isFinite(x))
    samples.push({target,progress,error:x-target})
  }
  assert.ok(samples.length)
  return {samples}
}

async function cornerDrag(frame,move,ix,dir,initial){
  // Track the raised surface even when the stationary and moving sheets
  // merge. The ordinary drag probe instead counts that step as landed.
  const sample=async()=>{
    const point=await frame.evaluate(()=>window.sampleHold(true))
    assert.ok(Number.isFinite(point.x)&&Number.isFinite(point.y))
    return point
  }
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
  await frame.waitForTimeout(350)
  const down=await sample()
  await move(ix-dir*11)
  const moved=await sample()
  await frame.waitForTimeout(350)
  const still=await sample()
  await move(ix-dir*112)
  const far=await sample()
  await move(ix)
  const back=await sample()
  assert.ok(moved.held&&still.held&&far.held&&back.held)
  assert.equal(back.progress,+(dir<0))
  return {downPx:distance(initial,down),downFrames:down.frame-initial.frame,
    stopPx:distance(moved,still),stopFrames:still.frame-moved.frame,returnPx:distance(initial,back),
    points:{initial,down,moved,still,far,back}}
}

async function exercise(browser,label,dir,cfg,x,y,zoom,size=viewport){
  const start=cfg.pageCount===2?+(dir<0):Math.floor((cfg.pageCount||12)/4)
  const page=await browser.newPage({viewport:size,deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(c=>{
      if(window===top)localStorage.setItem('book3d.config',JSON.stringify(c))
    },{version:1,ornament:true,opening:180,pageIndex:start,pageDuration:.3,...(hover?{}:{pageHover:0}),...cfg})
    if(release)await page.addInitScript(observeRelease)
    await page.goto(url.href)
    await page.frameLocator('iframe').locator('canvas').first().waitFor()
    await page.locator('.original-status').waitFor({state:'hidden'})
    const frame=page.frames().find(f=>f.url().includes('studio=1'))
    const rect=await page.locator('iframe').boundingBox()
    const idle=()=>frame.waitForFunction(()=>window.studioDriver?.snapshot().idle)
    await idle()
    if(zoom!==1){
      await frame.evaluate(z=>window.studioZoom(z),zoom)
      await idle()
    }
    const ix=Math.round(rect.width*(dir===1?x:1-x)),iy=Math.round(rect.height*y)
    const move=x=>page.mouse.move(rect.x+x,rect.y+iy)
    if(!touch)await move(ix)
    if(hover)await frame.waitForFunction(()=>window.studioDriver.book.children.some(o=>o.visible&&o.userData.span?.lift))
    await idle()
    const actual=await frame.evaluate(identify,[ix,iy])
    assert.equal(actual.face,+(dir<0))
    assert.equal(actual.start,start)
    assert.ok(Math.abs(actual.zoom-zoom)<1e-5)
    if(release){
      const strokes=await releaseTrial({page,frame,rect,ix,iy,dir,start,idle,touch})
      assert.deepEqual(errors,[])
      return {label,dir,ix,iy,viewport:size,...actual,strokes}
    }
    const initial=hover&&await frame.evaluate(()=>window.sampleHold(true))
    if(hover)assert.ok(Math.hypot(initial.x-ix,initial.y-iy)<.01,'抓取点与鼠标起点不符')
    await page.mouse.down()
    const result=hover?await cornerDrag(frame,move,ix,dir,initial):await drag(frame,move,ix,dir,rect.width)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await idle()
    const after=await frame.evaluate(()=>window.studioDriver.snapshot())
    assert.deepEqual([after.settled,after.target,after.progress],[start,start,null])
    assert.deepEqual(errors,[])
    return {label,dir,ix,iy,...actual,...result}
  }finally{await page.close()}
}

function summarize(trials){
  const errors=trials.flatMap(t=>t.samples.map(s=>Math.abs(s.error))).sort((a,b)=>a-b)
  const p=q=>+errors[Math.floor((errors.length-1)*q)].toFixed(3)
  return {grips:trials.length,measured:errors.length,landed:trials.length*portions.length-errors.length,
    medianPx:p(.5),p95Px:p(.95),maxPx:p(1)}
}

const browser=await openBrowser()
try{
  const trials=[]
  if(release){
    const sizes=[{width:320,height:700},{width:390,height:844}]
    if(!touch)sizes.push(viewport)
    for(const size of sizes)for(const zoom of [1,3])for(const dir of [1,-1]){
      const cfg={pitch:5,yaw:dir*38-28}
      trials.push(await exercise(browser,'angle',dir,cfg,.73,.5,zoom,size))
    }
  }else for(const [label,[cfg,x,y]] of Object.entries(hover?corners:cases)){
    for(const zoom of hover?[1]:[1,3])for(const dir of [1,-1]){
      trials.push(await exercise(browser,label,dir,cfg,x,y,zoom))
    }
  }
  const max=k=>+Math.max(...trials.map(t=>t[k])).toFixed(4)
  const results=release?releaseSummary(trials,touch):hover?{grips:trials.length,maxDownPx:max('downPx'),maxDownFrames:max('downFrames'),
    maxStopPx:max('stopPx'),maxStopFrames:max('stopFrames'),maxReturnPx:max('returnPx')}:
    {regular:summarize(trials.filter(t=>t.label!=='angle')),oblique:summarize(trials.filter(t=>t.label==='angle'))}
  console.log(JSON.stringify({browser:browser.version(),renderer:trials[0].renderer,viewport:release?undefined:viewport,...results,
    trials:process.env.STUDIO_RAW==='1'?trials:undefined},null,2))
}finally{await browser.close()}
