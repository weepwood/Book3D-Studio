// Drive real pointer events. Follow the originally touched UV on the
// indexed rendering surface, independently of the gesture predictor.
import assert from 'node:assert/strict'
import {openBrowser,url} from './studio-browser.mjs'

const cases={
  standard:[{},.70,.5],
  album:[{pageCount:40,thickness:60,autoThickness:false},.71,.5],
  wide:[{pageCount:40,width:250,height:120,thickness:8,autoThickness:false,pageCurl:1,pageCorner:1},.78,.5],
  thick:[{pageCount:40,width:90,height:120,thickness:80,boardThickness:.8,autoThickness:false,pageCurl:1,pageCorner:1},.69,.38],
  short:[{pageCount:2,thickness:60,autoThickness:false,pageCurl:1,pageCorner:1},.76,.34],
  angle:[{yaw:10,pitch:5},.73,.5]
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
  let material
  window.sampleHold=async()=>{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    const {progress,held}=d.snapshot()
    const mesh=d.book.children.find(o=>o.visible&&o.userData.span?.drag)
    if(!mesh||!held)return {progress,held}
    const {ids,weights}=material??=locate(mesh.geometry)
    const position=mesh.geometry.attributes.position
    const point=new k.Vector3(),vertex=new k.Vector3()
    ids.forEach((id,i)=>point.addScaledVector(vertex.fromBufferAttribute(position,id),weights[i]))
    point.applyMatrix4(mesh.matrixWorld).project(d.store.camera)
    return {progress,held,x:(point.x+1)*innerWidth*.5}
  }
  const {width,height,thickness,pageCount}=d.c
  const gl=d.store.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
  return {u:face?1-u:u,v,face,zoom:window.studioRemember().zoom,w:innerWidth,h:innerHeight,
    c:{width,height,thickness,pageCount},start:d.snapshot().settled,
    renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'}
}

async function exercise(browser,label,dir,cfg,x,y,zoom){
  const start=cfg.pageCount===2?+(dir<0):Math.floor((cfg.pageCount||12)/4)
  const page=await browser.newPage({viewport,deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(c=>{
      if(window===top)localStorage.setItem('book3d.config',JSON.stringify(c))
    },{version:1,ornament:true,opening:180,pageIndex:start,pageDuration:.3,pageHover:0,...cfg})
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
    await move(ix)
    await idle()
    const actual=await frame.evaluate(identify,[ix,iy])
    assert.equal(actual.face,+(dir<0))
    assert.equal(actual.start,start)
    assert.ok(Math.abs(actual.zoom-zoom)<1e-5)
    await page.mouse.down()
    const samples=[]
    let last=+(dir<0)
    for(const t of portions){
      const target=ix-Math.round(2*(ix-rect.width/2)*t)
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
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await idle()
    const after=await frame.evaluate(()=>window.studioDriver.snapshot())
    assert.deepEqual([after.settled,after.target,after.progress],[start,start,null])
    assert.deepEqual(errors,[])
    return {label,dir,ix,iy,...actual,samples}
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
  for(const [label,[cfg,x,y]] of Object.entries(cases)){
    for(const zoom of [1,3])for(const dir of [1,-1]){
      trials.push(await exercise(browser,label,dir,cfg,x,y,zoom))
    }
  }
  const regular=summarize(trials.filter(t=>t.label!=='angle'))
  const oblique=summarize(trials.filter(t=>t.label==='angle'))
  console.log(JSON.stringify({browser:browser.version(),renderer:trials[0].renderer,viewport,regular,oblique,
    trials:process.env.STUDIO_RAW==='1'?trials:undefined},null,2))
}finally{await browser.close()}
