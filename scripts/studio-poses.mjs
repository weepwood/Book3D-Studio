// Pose only the temporary Playwright reader. No pause/debug interface is
// added to the public application. The regular PNG path renders every pose.
import {openBrowser,url} from './studio-browser.mjs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'

const dir='test-results/studio-poses'
const pickup=process.argv.includes('--pickup')
const seams=pickup||process.argv.includes('--seams')
const modes=['open','turn','joint','top','side','oblique']
const steps=[0,25,50,75,100]
const samples=pickup?[
  {pageCount:2,pageIndex:0,width:250,height:120,boardThickness:3,thickness:8},
  {pageCount:3,pageIndex:1,width:90,height:320,boardThickness:3,thickness:8,spineStyle:'square'},
  {pageCount:12,pageIndex:3,thickness:8.83,pageCurl:.72,pageCorner:.65,coverFlex:.28,pageInset:2.5},
  {pageCount:40,pageIndex:19,width:250,height:320,boardThickness:2,thickness:25},
  {pageCount:40,pageIndex:0,width:250,height:270,boardThickness:2,thickness:40},
  {pageCount:40,pageIndex:10,width:250,height:270,boardThickness:2,thickness:80},
  {pageCount:40,pageIndex:19,width:150,height:270,boardThickness:3,thickness:60,spineStyle:'square'}
].map(c=>({autoThickness:false,pageCurl:1,pageCorner:1,coverFlex:1,pageInset:3,...c})):[
  {pageCount:2,pageIndex:0,title:'Field Journal',spineStyle:'square',coverColor:'#76392e',inkColor:'#ead5a5'},
  {pageCount:3,pageIndex:0,width:235,height:145,finish:'matte',title:'Modern Systems',
    coverColor:'#e5d5b7',inkColor:'#293338',roughness:.85,pageCorner:1,pageCurl:1},
  {pageCount:12,pageIndex:2},
  {pageCount:40,pageIndex:10,autoThickness:false,thickness:60,spineStyle:'square',
    title:'After the Light',coverColor:'#202b44',inkColor:'#c7d6f0',finish:'gloss',roughness:.24}
]

if(seams&&!pickup)samples.push({width:90,height:320,pageCount:40,pageIndex:11,thickness:80,autoThickness:false,
  boardThickness:.8,spineStyle:'rounded',pageCurl:1,pageCorner:1})
const views=['front','back','spine','side','top','oblique','perspective']
// Replay known curvature and cut-edge cases. Keep the pickup constant
// as the inspection camera moves, including behind the book.
const held=[
  [.3,.84,1,1,.18],[3.4,.63,.91,-1,0],[8.5,.63,.967,-1,0],[20,.5,1,1,0],
  [32,.84,1,0,0,1],[38,.66,1,-1,0],[39,.82,1,-1,0,1],[39.5,.72,1,-1,0],
  [44,.84,1,-1,.18,1],[52,.63,1,-1,0],[55,.84,1,-1,0,.5],
  [61,.84,1,.25,.18],[63,.9,1,1,0,1],[82,.84,1,-1,0],
  [39,.83,1,1,0,1,1],[54,.84,1,0,0,1,.5],[60,.85,1,-1,.18,1,1],
  [69,.84,1,.25,0,1,1,1],[78,.84,1,-1,0,1,1,1]
]
const checks=pickup?views.flatMap(direction=>[1,-1].flatMap(drag=>
  held.map(([percent,u,load,grip,lift,roll,compression,edgeOn])=>
    ({mode:'pickup',direction,percent,drag,u,load,grip,lift,roll,compression,edgeOn}))
)):views.flatMap(direction=>[
  ...steps.map(percent=>({mode:'open',direction,percent})),
  ...[.5,25,50,75,99.5].map(percent=>({mode:'turn',direction,percent})),
  {mode:'packet',direction,percent:50}
])

async function pose({mode,percent,direction,drag=1,u,load,grip=-.92,lift=0,roll,compression,edgeOn}){
  const driver=window.studioDriver,m=driver.motion,c=driver.c
  const angle=mode==='open'?percent*1.8:180
  const turning=mode!=='open'&&percent>0
  const joint=mode==='joint',axis=direction??mode,sloped=axis==='oblique'
  const view=joint?'top':sloped?'front':axis==='open'||axis==='turn'?'perspective':axis
  window.studioPose(view,false,1)
  // The close-up and the full top view use the same axis. Explicitly
  // reset the lens between poses even when the preset did not change.
  const rad=Math.PI/180
  window.studioRestore({...window.studioRemember(),zoom:1,panX:0,panY:0,
    x:sloped?-34*rad:0,y:sloped?42*rad:0})
  const start=drag>0?c.pageIndex:Math.ceil(c.pageCount/2)-c.pageIndex
  const p=drag>0?percent/100:1-percent/100
  m.sync(c.pageCount,start,angle,c.pageDuration,true)
  if(turning){
    if(mode==='packet'){
      m.sync(c.pageCount,Math.ceil(c.pageCount/2),180,c.pageDuration)
      if(!m.pause())throw Error('无法暂停跳转')
    }else{
      if(lift){m.hint(drag,grip,lift);m.tick(1,c.pageDuration)}
      if(!m.grab(drag,grip))throw Error('无法抓取纸页')
      if(mode==='pickup')m.turn.pressure={u,load,roll,compression,edgeOn}
    }
    m.scrub(p,0)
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
  const png=await window.studioCapture(1,Boolean(direction),direction?1024:1600)
  const {opening,progress,settled}=driver.snapshot()
  if(Math.abs(opening-angle/180)>1e-6||
      (turning&&percent<100&&(progress===null||Math.abs(progress-p)>1e-6))||
      settled!==start+drag*Number(turning&&percent===100))throw Error('画面未到达指定姿态')
  // Project 88% of the cover height, or 96% of the trimmed sheet during pickup.
  // Keep the same reference lines on the visual frames as on the
  // transparent probes, including close-ups and the two settled ends.
  function bindingLines(w,h){
    const camera=driver.store.camera
    const project=point=>{
      point.project(camera)
      return [(1+point.x)*w/2,(1-point.y)*h/2]
    }
    const endpoints=[-1,1].map(side=>mode==='pickup'?(c.height-2*c.pageInset)*.048*side:c.height*.044*side)
    const lines=[endpoints.map(y=>project(driver.book.position.clone().set(0,y,0).applyMatrix4(driver.book.matrixWorld)))]
    // The first triangle of each printed face starts at the sewn edge.
    // Average the adjoining edges before projection so a physical opening
    // is sampled in its middle, not on one of its opaque boundaries.
    const root=(mesh,face,y)=>{
      const g=mesh.geometry,k=g.index.getX(g.groups[face].start)
      return mesh.position.clone().fromBufferAttribute(g.attributes.position,k).setY(y).applyMatrix4(mesh.matrixWorld)
    }
    const stacks=driver.blocks.map(b=>b.mesh).filter(m=>m.visible)
      .sort((a,b)=>a.userData.span.lo-b.userData.span.lo)
    // The projection uses a straight line. Check that every vertex between
    // its ends, including the separately shaded edge, really is on it.
    for(const {geometry:g} of stacks){
      const pos=g.attributes.position
      const cols=g.index.getX(g.groups[0].start+2)
      const faceSize=g.index.getX(g.groups[1].start)
      const rows=faceSize/cols
      if(!Number.isInteger(rows)||rows<2)throw Error('纸面网格行数异常')
      for(let face=0;face<2;face++){
        const first=face*faceSize
        for(let i=0;i<rows;i++){
          const j=first+cols*i,edge=pos.count-2*(i+1)+face
          const y=(i/(rows-1)-.5)*(c.height-2*c.pageInset)*.1
          if(pos.getX(j)!==pos.getX(first)||pos.getZ(j)!==pos.getZ(first)||
            !(Math.abs(pos.getY(j)-y)<1e-6)||pos.getX(edge)!==pos.getX(j)||
            pos.getY(edge)!==pos.getY(j)||pos.getZ(edge)!==pos.getZ(j))
            throw Error('纸根中间顶点或切面错位')
        }
      }
    }
    // On a partial opening the front endpaper can separate from the
    // following pages, so an open cover can expose a third block.
    const minimum=turning&&percent<100?3:opening?2:1
    if(stacks.length<minimum||stacks.length!==m.spans(c.pageCoupling).length)throw Error('异常纸叠数量')
    if(mode==='pickup'){
      const span=stacks[1].userData.span
      if(span.drag!==drag||span.pressure?.u!==u||span.pressure.load!==load||
        span.pressure.roll!==roll||span.pressure.compression!==compression||span.pressure.edgeOn!==edgeOn)
        throw Error('纸页受力状态丢失')
    }
    let gap=0
    for(let i=1;i<stacks.length;i++){
      if(stacks[i-1].userData.span.hi!==stacks[i].userData.span.lo)throw Error('装订边界不连续')
      lines.push(endpoints.map(y=>{
        const a=root(stacks[i-1],1,y),b=root(stacks[i],0,y)
        gap=Math.max(gap,a.distanceTo(b))
        return project(a.lerp(b,.5))
      }))
    }
    if(!(gap<1e-6)||!lines.flat(2).every(Number.isFinite))throw Error('装订线投影或纸根间距异常')
    return {lines,gap}
  }
  const image=await createImageBitmap(png)
  const {width:w,height:h}=image
  if(Math.max(w,h)!==(direction?1024:1600))throw Error('导出尺寸异常')
  const {lines,gap}=bindingLines(w,h)
  if(direction){
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    ctx.drawImage(image,0,0)
    image.close()
    const data=ctx.getImageData(0,0,w,h).data
    if(data[3]!==0)throw Error('透明背景未生效')
    const seen=new Set()
    let minAlpha=255
    for(const [a,b] of lines){
      const count=Math.max(1,Math.ceil(2*Math.hypot(b[0]-a[0],b[1]-a[1])))
      for(let i=0;i<=count;i++){
        const x=Math.floor(a[0]+(b[0]-a[0])*i/count),y=Math.floor(a[1]+(b[1]-a[1])*i/count)
        if(!(x>=0&&x<w&&y>=0&&y<h))throw Error('装订线超出导出区域')
        const offset=y*w+x
        seen.add(offset)
        minAlpha=Math.min(minAlpha,data[4*offset+3])
      }
    }
    return {lines,gap,pixels:seen.size,minAlpha,opening,progress,settled}
  }
  image.close()
  const src=await new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result)
    r.onerror=reject
    r.readAsDataURL(png)
  })
  const {zoom,x,y}=window.studioRemember()
  const {position,scale}=driver.pivot
  return {src,opening,progress,settled,view,zoom,x,y,pose:{x:position.x,y:position.y,scale:scale.x},
    projection:{width:w,height:h,lines,gap}}
}

const browser=await openBrowser()
try{
  const frames=[]
  const viewport=seams?{width:1360,height:850}:{width:1490,height:894}
  await mkdir(dir,{recursive:true})
  for(const [id,sample] of samples.entries()){
    const page=await browser.newPage({viewport,deviceScaleFactor:1})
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
    if(seams){
      for(const check of checks){
        const result=await frame.evaluate(pose,check)
        const entry={id,...check,...result}
        if(errors.length||result.minAlpha<240)throw Error(JSON.stringify({entry,errors}))
        frames.push(entry)
      }
      await page.close()
      console.log(sample.pageCount+' 页 · '+(sample.width??150)+' mm 宽 · '+checks.length+' 次装订线检查')
      continue
    }
    await mkdir(dir+'/'+sample.pageCount,{recursive:true})
    for(const mode of modes)for(const percent of steps){
      const {src,...readback}=await frame.evaluate(pose,{mode,percent})
      const file=sample.pageCount+'/'+mode+'-'+percent+'.png'
      const bytes=Buffer.from(src.split(',')[1],'base64')
      if(errors.length||bytes.length<5000)throw Error(file+' '+errors.join(', '))
      await writeFile(dir+'/'+file,bytes)
      frames.push({file,mode,percent,...readback})
    }
    await page.close()
    console.log(sample.pageCount+' 页 · '+modes.length*steps.length+' 张')
  }
  const file=dir+(pickup?'/pickup.json':seams?'/seams.json':'/poses.json')
  await writeFile(file,JSON.stringify({browser:browser.version(),viewport,samples,frames},null,2))
  console.log(file)
  if(!seams){
    // Inline the coordinates so the inspection page also works from file://.
    // PNG captures stay separate and are loaded one row at a time.
    const template=await readFile(new URL('./studio-inspector.html',import.meta.url),'utf8')
    const captures=Object.fromEntries(frames.map(({file,projection})=>[file.slice(0,-4),{file,projection}]))
    const html=template.replace('/*STUDIO_CAPTURES*/null',()=>JSON.stringify(captures))
    if(html===template)throw Error('缺少定位帧数据插入点')
    await writeFile(dir+'/index.html',html)
    console.log(dir+'/index.html')
  }
}finally{await browser.close()}
