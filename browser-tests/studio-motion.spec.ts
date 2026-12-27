import {test,expect,type Page} from '@playwright/test'
import {installGripProbe} from '../scripts/studio-grip.mjs'
import type {StudioDriver} from '../src/editor/bound/driver'
import {choose} from './select-helper'

type Studio=Window & {
  studioDriver:StudioDriver
  studioRemember:()=>{zoom:number,view:string,panX:number,panY:number}
  studioCapture:(scale:number,transparent:boolean,edge?:number)=>Promise<Blob>
}
type MeasuredGrip=Window & {
  locatePaper:(dir:number)=>[number,number]
  identifyGrip:(at:number[])=>{face:number,u:number}
  sampleHold:()=>Promise<{x:number,progress:number,held:boolean}>
}
async function start(page:Page,config:Record<string,unknown>={}){
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',msg=>{
    if(msg.type()==='error'&&/WebGL|Shader|GL_INVALID|THREE\./i.test(msg.text()))errors.push(msg.text())
  })
  await page.addInitScript(c=>{
    if(top===self)localStorage.setItem('book3d.config',JSON.stringify({version:1,...c}))
  },config)
  await page.goto('/')
  const iframe=page.locator('iframe[title="原版 3D 书本"]')
  const body=page.frameLocator('iframe').locator('body')
  await expect(body.locator('canvas').first()).toBeVisible({timeout:25000})
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:30000})
  const read=()=>body.evaluate(()=>(window as Studio).studioDriver.snapshot())
  const stable=(index:number)=>expect.poll(read,{timeout:18000}).toMatchObject({idle:true,held:false,settled:index,target:index})
  const count=page.locator('.page-counter')
  const bounds=(await iframe.boundingBox())!
  const xy=(u:number,v:number)=>[bounds.x+bounds.width*u,bounds.y+bounds.height*v] as const
  return {read,stable,count,body,errors,xy,iframe}
}

test('首次封面、恢复标题和重新加载后相同项目的 PNG 保持一致',async({page})=>{
  const {stable,errors}=await start(page)
  await stable(0)
  await page.getByText('材质',{exact:true}).first().click()
  const title=page.locator('.right input[maxlength="160"]').first()
  const initial=await title.inputValue()
  const capture=async()=>{
    const result=page.waitForEvent('download')
    await page.getByRole('button',{name:'保存 PNG'}).click()
    const bytes:Buffer[]=[]
    for await(const chunk of await (await result).createReadStream())bytes.push(chunk)
    return Buffer.concat(bytes).toString('base64')
  }
  const original=await capture()
  await title.fill('Updated')
  const changed=await capture()
  await title.fill(initial)
  const restored=await capture()
  await page.reload()
  await expect(page.frameLocator('iframe').locator('canvas').first()).toBeVisible({timeout:25000})
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:30000})
  await stable(0)
  const reloaded=await capture()
  const diff=await page.evaluate(async data=>{
    const [a,b,c,d]=await Promise.all(data.map(async base64=>{
      const img=new Image()
      img.src='data:image/png;base64,'+base64
      await img.decode()
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
      canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
      ctx.drawImage(img,0,0)
      return ctx.getImageData(0,0,canvas.width,canvas.height).data
    }))
    const changes=(other:Uint8ClampedArray)=>{
      if(other.length!==a.length)throw Error('封面导出尺寸改变')
      let n=0
      for(let i=0;i<a.length;i++)if(Math.abs(a[i]-other[i])>1)n++
      return n
    }
    return [changes(b),changes(c),changes(d)]
  },[original,changed,restored,reloaded])
  expect(diff[0]).toBeGreaterThan(100)
  expect(diff[1]).toBe(0)
  expect(diff[2]).toBe(0)
  expect(errors).toEqual([])
})

test('透明 PNG 中的方背、打开后的书沟和手持翻页保持连续',async({page})=>{
  const {read,stable,body,errors,xy}=await start(page,{
    pageCount:40,pageIndex:10,thickness:60,autoThickness:false,spineStyle:'square',pageCurl:1,pageCorner:1
  })
  const view=page.getByRole('combobox',{name:'视口方向'})
  const select=async(direction:string)=>{
    await choose(view,direction)
    await expect.poll(()=>body.evaluate(()=>(window as Studio).studioRemember().view)).toBe(direction)
  }
  const inspect=async()=>{
    const result=await body.evaluate(async()=>{
      const png=await (window as Studio).studioCapture(1,true,1024)
      const image=await createImageBitmap(png)
      const canvas=document.createElement('canvas')
      const w=canvas.width=image.width,h=canvas.height=image.height
      const ctx=canvas.getContext('2d')!
      ctx.drawImage(image,0,0)
      image.close()
      const data=ctx.getImageData(0,0,w,h).data
      const alpha=(x:number,y:number)=>data[(y*w+x)*4+3]
      // On the central rows the silhouette must be solid, even as
      // the moving sheet reveals the opposite page. Exclude the
      // two antialiased outermost pixels from each end of the run.
      let holes=0,minWidth=w
      for(let y=Math.round(.36*h);y<.64*h;y++){
        let l=0,r=w-1
        while(l<w&&alpha(l,y)<250)l++
        while(r>l&&alpha(r,y)<250)r--
        minWidth=Math.min(minWidth,r-l+1)
        for(let x=l+2;x<=r-2;x++)if(alpha(x,y)<240)holes++
      }
      return {holes,minWidth,corner:alpha(0,0)}
    })
    expect(result.corner).toBe(0)
    expect(result.minWidth).toBeGreaterThan(80)
    expect(result.holes).toBe(0)
  }
  await select('spine')
  await stable(10)
  await inspect()
  await select('perspective')
  await page.getByRole('button',{name:'打开书籍'}).click()
  await expect.poll(async()=>(await read()).opening,{timeout:18000}).toBe(1)
  await stable(10)
  await inspect()
  await page.mouse.move(...xy(.77,.69))
  await page.mouse.down()
  await page.mouse.move(...xy(.5,.57),{steps:6})
  await expect.poll(read).toMatchObject({held:true})
  await inspect()
  await page.mouse.up()
  expect(errors).toEqual([])
})

test('开书第一帧之前点下一页，先展开原跨页再翻到下一跨页',async({page})=>{
  const {stable,count,errors}=await start(page,{opening:0,pageDuration:.5})
  await stable(0)
  const frame=page.frames().find(f=>f.url().includes('studio=1'))!
  // Hold only this iframe. The two real toolbar commands reach the
  // driver in distinct tasks, with no cover animation frame in between.
  await frame.evaluate(()=>{
    const schedule=window.requestAnimationFrame.bind(window)
    document.body.setAttribute('data-hold-opening','')
    window.requestAnimationFrame=callback=>schedule(function run(time){
      if(document.body.hasAttribute('data-hold-opening'))schedule(run)
      else callback(time)
    })
  })
  await page.getByRole('button',{name:'打开书籍',exact:true}).click()
  await page.getByRole('button',{name:'下一页',exact:true}).click()
  const read=()=>frame.evaluate(()=>(window as Studio).studioDriver.snapshot())
  await expect.poll(read).toMatchObject({opening:0,settled:0,target:1})
  const poses=await frame.evaluate(async()=>{
    document.body.removeAttribute('data-hold-opening')
    const driver=(window as Studio).studioDriver
    const poses=[]
    do{
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
      poses.push(driver.snapshot())
    }while(!poses.at(-1)!.idle&&poses.length<480)
    return poses
  })
  expect(poses.some(s=>s.opening>0&&s.opening<1)).toBe(true)
  expect(poses.filter(s=>s.opening<1).every(s=>s.settled===0&&s.progress===null)).toBe(true)
  expect(poses.some(s=>s.opening===1&&s.progress!==null&&s.progress>.25&&s.progress<.75)).toBe(true)
  await stable(1)
  await expect(count).toHaveText('2–3 / 12')
  expect(errors).toEqual([])
})

test('连续慢帧只降低运动中的缓冲分辨率，导出和落页后恢复原始像素',async({page})=>{
  await page.addInitScript(()=>{
    if(window===top)return
    const schedule=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=callback=>schedule(time=>{
      if(document.body?.hasAttribute('data-slow'))setTimeout(()=>callback(time),85)
      else callback(time)
    })
  })
  const {body,stable,errors}=await start(page,{opening:180,pageDuration:2})
  await stable(0)
  const size=()=>body.locator('canvas').first().evaluate((canvas:HTMLCanvasElement)=>[canvas.width,canvas.height])
  const native=await size()
  await body.evaluate(el=>el.setAttribute('data-slow',''))
  await body.press('ArrowRight')
  await expect.poll(async()=>(await size())[0],{timeout:12000}).toBeLessThan(native[0])
  const exported=await body.evaluate(async()=>{
    const blob=await (window as Studio).studioCapture(1,true)
    const bitmap=await createImageBitmap(blob)
    const dimensions=[bitmap.width,bitmap.height]
    bitmap.close()
    return dimensions
  })
  expect(exported).toEqual(native)
  await body.evaluate(el=>el.removeAttribute('data-slow'))
  await stable(1)
  expect(await size()).toEqual(native)
  expect(errors).toEqual([])
})

test('延迟解码不闪白、不提前改页码，导出只等待当前跨页',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const pages=await page.evaluate(()=>['#e51d14','#16c243','#173be2'].map(color=>{
    const c=document.createElement('canvas')
    c.width=160;c.height=240
    const ctx=c.getContext('2d')!
    ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height)
    return c.toDataURL()
  }))
  await page.addInitScript(slow=>{
    if(top!==self)return
    const decode=HTMLImageElement.prototype.decode
    const gate=new Promise<void>(resolve=>window.addEventListener('let-page-render',()=>resolve(),{once:true}))
    HTMLImageElement.prototype.decode=async function(){
      if(this.src===slow)await gate
      await decode.call(this)
    }
  },pages[2])
  const {read,body,stable,count,errors}=await start(page,{opening:180,pageImages:pages,pageCount:3,pageBleed:0})
  const inspect=()=>body.evaluate(async()=>{
    const png=await (window as Studio).studioCapture(1,true,640)
    const image=await createImageBitmap(png)
    const canvas=document.createElement('canvas')
    canvas.width=image.width;canvas.height=image.height
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(image,0,0);image.close()
    const sample=(u:number)=>{
      const rgba=ctx.getImageData(Math.floor(u*canvas.width),Math.floor(canvas.height/2),1,1).data
      const rgb=Array.from(rgba.slice(0,3))
      if(rgba[3]!==255)return 'empty'
      if(Math.max(...rgb)-Math.min(...rgb)<70)return 'paper'
      return ['red','green','blue'][rgb.indexOf(Math.max(...rgb))]
    }
    return [sample(.29),sample(.71)]
  })
  await stable(0)
  await body.press('ArrowRight')
  await expect.poll(read).toMatchObject({target:1})
  await expect(count).toHaveText('1 / 3 · 翻页中')
  expect((await read()).settled).toBe(0)
  expect((await read()).idle).toBe(false)
  await body.press('Home')
  await stable(0)
  expect(await inspect()).toEqual(['paper','red'])
  await body.press('ArrowRight')
  await expect.poll(read).toMatchObject({target:1,idle:false})
  const saved=inspect()
  await page.evaluate(()=>window.dispatchEvent(new Event('let-page-render')))
  expect(await saved).toEqual(['green','blue'])
  await stable(1)
  await expect(count).toHaveText('2–3 / 3')
  await body.press('End')
  await stable(2)
  expect(await inspect()).toEqual(['paper','paper'])
  await body.press('ArrowLeft')
  await stable(1)
  expect(await inspect()).toEqual(['green','blue'])
  expect(errors).toEqual([])
})

test('按住在途纸页立即停下，未拖动时松手只完成原来的一次翻页',async({page})=>{
  const {read,stable,count,xy,errors}=await start(page,{opening:180,pageDuration:2})
  await stable(0)
  await page.getByRole('button',{name:'下一页',exact:true}).click()
  await expect.poll(async()=>(await read()).progress??0,{intervals:[25,50]}).toBeGreaterThan(.04)
  await page.mouse.move(...xy(.66,.53))
  await page.mouse.down()
  await expect.poll(read).toMatchObject({held:true,idle:true,settled:0,target:1})
  const {progress,frame}=await read()
  expect(progress).toBeGreaterThan(0)
  await page.waitForTimeout(420)
  expect(await read()).toMatchObject({progress,frame,held:true})
  await page.mouse.up()
  await stable(1)
  await expect(count).toHaveText('2–3 / 12')
  expect(errors).toEqual([])
})

test('抓住正在翻动的纸页时，较新的导航命令优先于松手回退',async({page})=>{
  const {read,stable,count,xy,errors}=await start(page,{opening:180,pageDuration:1.7})
  const next=page.getByRole('button',{name:'下一页',exact:true})
  await stable(0)
  await next.click()
  await expect.poll(async()=>(await read()).progress??0).toBeGreaterThan(.02)
  await page.mouse.move(...xy(.79,.55))
  await page.mouse.down()
  await page.mouse.move(...xy(.52,.6))
  await expect.poll(read).toMatchObject({held:true,settled:0,target:1})
  // Keep pointer capture while invoking the outer toolbar independently.
  await next.evaluate(button=>(button as HTMLButtonElement).click())
  await expect.poll(read).toMatchObject({held:false,target:2})
  await page.mouse.up()
  await stable(2)
  await expect(count).toHaveText('4–5 / 12')
  expect(errors).toEqual([])
})

test('按住翘起的页角和短拖后停住时保持形状，取消后收回纸角',async({page})=>{
  const {stable,read,errors,xy,count}=await start(page,{opening:180,pageIndex:2,pageHover:1,pageCorner:1})
  await stable(2)
  const rest=await read()
  const mouse=page.mouse
  await mouse.move(...xy(.80,.69))
  await expect.poll(async()=>{
    const s=await read()
    return s.idle&&s.triangles>rest.triangles
  },{timeout:18000}).toBe(true)
  const raised=await read()
  await mouse.down()
  await page.waitForTimeout(350)
  expect(await read()).toMatchObject({idle:true,frame:raised.frame,triangles:raised.triangles})
  await mouse.move(...xy(.78,.69))
  await expect.poll(read,{timeout:18000}).toMatchObject({idle:true,held:true,settled:2})
  const paused=await read()
  expect(paused.progress).toBeGreaterThan(0)
  await mouse.move(...xy(.78,.51),{steps:8})
  await mouse.move(...xy(.78,.69),{steps:8})
  await page.waitForTimeout(350)
  expect(await read()).toMatchObject({idle:true,frame:paused.frame,progress:paused.progress})
  await mouse.move(...xy(.80,.69))
  await expect.poll(read,{timeout:18000}).toMatchObject({idle:true,progress:0,triangles:raised.triangles})
  await page.keyboard.press('Escape')
  await mouse.up()
  await stable(2)
  expect((await read()).triangles).toBe(rest.triangles)
  await expect(count).toHaveText('4–5 / 12')
  expect(errors).toEqual([])
})

test('抓住书角、拖回、失焦取消与落页使用同一页码',async({page})=>{
  const {read,stable,count,xy,body,errors}=await start(page,{opening:180})
  const mouse=page.mouse
  const move=(x:number,y:number,steps=1)=>mouse.move(...xy(x,y),{steps})
  await stable(0)
  await move(.81,.69);await mouse.down()
  await move(.51,.57,7)
  await expect.poll(read).toMatchObject({held:true,target:0,settled:0})
  expect((await read()).progress).toBeGreaterThan(.2)
  await move(.79,.62,5);await mouse.up()
  await stable(0)
  await mouse.down();await move(.32,.65,8)
  await body.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await mouse.up()
  await stable(0)
  await move(.79,.62);await mouse.down();await move(.30,.52,9)
  await expect.poll(read).toMatchObject({held:true})
  await mouse.up()
  await stable(1)
  await expect(count).toHaveText('2–3 / 12')
  await mouse.click(...xy(.27,.55))
  await stable(0)
  await expect(count).toHaveText('1 / 12')
  expect(errors).toEqual([])
})

test('连续改目标、快速反向和首尾跳转最终收敛，空闲停止绘制',async({page})=>{
  await page.addInitScript(()=>{
    if(window===top||!window.AudioContext)return
    const audio=window.AudioContext
    window.AudioContext=new Proxy(audio,{construct(Target,args){
      document.documentElement.dataset.audioStarted='true'
      return Reflect.construct(Target,args)
    }})
  })
  const {read,stable,count,body,errors}=await start(page,{opening:180,pageCount:39,pageDuration:1.6})
  await stable(0)
  await body.press('End')
  await expect.poll(read).toMatchObject({target:20})
  await expect.poll(async()=>Number((await read()).progress)).toBeGreaterThan(.04)
  await body.press('Home')
  await body.press('ArrowRight')
  await stable(1)
  await expect(count).toHaveText('2–3 / 39')
  await body.press('End');await stable(20)
  await expect(count).toHaveText('封底 / 39')
  await body.press('ArrowLeft');await stable(19)
  await expect(count).toHaveText('38–39 / 39')
  const before=await read()
  expect(before.triangles).toBeGreaterThan(0)
  expect(before.triangles).toBeLessThan(30000)
  expect(before.textures).toBeLessThan(34)
  await page.waitForTimeout(850)
  expect((await read()).frame).toBe(before.frame)
  expect(await body.evaluate(()=>document.documentElement.dataset.audioStarted)).toBeUndefined()
  expect(errors).toEqual([])
})

test('调整开本、厚度、内页数量复用同一 WebGL 画布',async({page})=>{
  const {read,stable,body,errors}=await start(page,{opening:180,pageIndex:2})
  await stable(2)
  const canvas=await body.locator('canvas').first().elementHandle()
  const input=async(label:string,n:number)=>{
    const field=page.getByLabel(label+' 数值')
    await field.fill(String(n));await field.press('Enter')
  }
  for(let i=1;i<=10;i++)await input('宽度',150+3*i)
  await input('总厚度',60)
  await page.getByText('内页',{exact:true}).first().click()
  await input('内页数量',40)
  await expect.poll(read).toMatchObject({width:180,leaves:22})
  await stable(2)
  await expect(body.locator('canvas')).toHaveCount(1)
  expect(await canvas!.evaluate(el=>el.isConnected&&el===document.querySelector('canvas'))).toBe(true)
  expect((await read()).textures).toBeLessThan(34)
  expect(errors).toEqual([])
})

test('减少动态效果即时落页，上下文恢复后可以继续阅读',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {read,stable,body,count,errors}=await start(page,{opening:180,pageCount:3})
  await stable(0)
  const frames=(await read()).frame
  await body.press('ArrowRight')
  await stable(1)
  expect((await read()).frame-frames).toBeLessThan(5)
  const supported=await body.evaluate(()=>{
    const gl=document.querySelector('canvas')!.getContext('webgl2')!
    const ext=gl.getExtension('WEBGL_lose_context')
    if(!ext)return false
    Object.assign(window,{restoreGraphics:()=>ext.restoreContext()})
    ext.loseContext()
    return true
  })
  expect(supported).toBe(true)
  await expect(page.locator('.original-status')).toContainText('图形环境已中断')
  await body.evaluate(()=>(window as Window & {restoreGraphics:()=>void}).restoreGraphics())
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:20000})
  await body.press('ArrowRight')
  await stable(2)
  await expect(count).toHaveText('封底 / 3')
  expect(errors).toEqual([])
})

test('背视点击与拖动不会穿过封壳抓住内页',async({page})=>{
  const {read,body,stable,xy,errors}=await start(page,{
    opening:180,pageCount:40,pageIndex:10,thickness:60,autoThickness:false
  })
  const select=async(view:string)=>{
    await choose(page.getByRole('combobox',{name:'视口方向'}),view)
    await expect.poll(()=>body.evaluate(()=>(window as Studio).studioRemember().view)).toBe(view)
    await stable(10)
  }
  await select('back')
  await page.mouse.click(...xy(.26,.475))
  await page.mouse.move(...xy(.74,.475))
  await page.mouse.down()
  await page.mouse.move(...xy(.27,.475),{steps:5})
  expect(await read()).toMatchObject({target:10,held:false,progress:null})
  await page.mouse.up()
  await select('front')
  await page.mouse.click(...xy(.74,.475))
  await stable(11)
  expect(errors).toEqual([])
})

test('滚轮追踪纸面，工具栏缩放保留视心，重置恢复构图',async({page})=>{
  const {body,stable,xy,errors}=await start(page,{opening:180,pageHover:0})
  const view=()=>body.evaluate(()=>(window as Studio).studioRemember())
  await stable(0)
  await page.mouse.move(...xy(.71,.55))
  await page.mouse.wheel(0,-620)
  await expect.poll(async()=>(await view()).zoom).toBeGreaterThan(1.5)
  await stable(0)
  const startZoom=await view()
  expect(startZoom.panX).toBeLessThan(-1)
  expect(startZoom.panY).toBeGreaterThan(.1)
  await page.mouse.wheel(0,620)
  await expect.poll(async()=>(await view()).zoom).toBeCloseTo(1,3)
  await stable(0)
  const restored=await view()
  expect(Math.hypot(restored.panX,restored.panY)).toBeLessThan(.05)
  await page.mouse.wheel(0,-2600)
  await expect.poll(async()=>(await view()).zoom).toBe(4)
  const close=await view()
  await page.getByRole('button',{name:'缩小视图'}).click()
  const far=await view()
  expect(far.zoom).toBeCloseTo(4/1.2)
  expect(far.panX/far.zoom).toBeCloseTo(close.panX/close.zoom,5)
  expect(far.panY/far.zoom).toBeCloseTo(close.panY/close.zoom,5)
  await page.getByRole('button',{name:'重置视角'}).click()
  await expect.poll(view).toMatchObject({panX:0,panY:0,zoom:1})
  await stable(0)
  expect(errors).toEqual([])
})

for(const [angle,dir] of [[0,1],[38,1],[45,-1],[55,1],[55,-1],[58,-1],[65,1],[65,-1],[67,1],[67,-1],[78,1],[78,-1]]){
  test(`${angle}° ${dir>0?'前翻':'后翻'}起翻时控制投影偏差，回拖时抓取点原路返回`,async({page})=>{
    await page.setViewportSize({width:1360,height:850})
    const {stable,iframe,errors}=await start(page,{
      opening:180,pageIndex:3,pageHover:0,pageDuration:.3,yaw:angle*dir-28,pitch:5
    })
    await stable(3)
    const frame=page.frames().find(f=>f.url().includes('studio=1'))!
    const rect=(await iframe.boundingBox())!
    await frame.evaluate(installGripProbe)
    const [x,y]=angle===38?[Math.round(rect.width*.73),Math.round(rect.height*.5)]:
      await frame.evaluate(d=>(window as MeasuredGrip).locatePaper(d),dir)
    const move=(dx:number)=>page.mouse.move(rect.x+x-dir*dx,rect.y+y)
    await move(0)
    const grip=await frame.evaluate(at=>(window as MeasuredGrip).identifyGrip(at),[x,y])
    expect(grip.face).toBe(+(dir<0))
    expect(grip.u).toBeCloseTo(.85,1)
    await page.mouse.down()
    // At grazing angles the rise of the leaf projects against the
    // direction of travel. Track this separately from return accuracy.
    const tolerance=angle===78?46:angle===67?7:2
    const outward=new Map<number,number>()
    for(const distance of [4,8,16,18,22,26,29,30,32,33,36,38,48,64,32,16,8]){
      await move(distance)
      const point=await frame.evaluate(()=>(window as MeasuredGrip).sampleHold())
      expect(point.held).toBe(true)
      expect(Math.abs(point.x-(x-dir*distance)),distance+'px').toBeLessThan(tolerance)
      const prev=outward.get(distance)
      if(prev!==undefined)expect(Math.abs(prev-point.x),'回拖 '+distance+'px').toBeLessThan(.1)
      else outward.set(distance,point.x)
    }
    await page.mouse.up()
    await stable(3)
    expect(errors).toEqual([])
  })
}

test('窄屏斜视下短拖回到原页，长拖仍能完成翻页',async({page})=>{
  await page.setViewportSize({width:320,height:700})
  const {read,stable,xy,errors}=await start(page,{
    opening:180,pageIndex:3,pageHover:0,pageDuration:.3,yaw:10,pitch:5
  })
  await stable(3)
  const [x,y]=xy(.73,.5)
  for(const distance of [16,112]){
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x-distance,y)
    const {held,progress}=await read()
    await page.mouse.up()
    expect(held).toBe(true)
    expect(progress).toBeGreaterThan(0)
    if(distance===16)expect(progress).toBeLessThan(.5)
    else expect(progress).toBeGreaterThan(.5)
    await stable(distance===16?3:4)
  }
  expect(errors).toEqual([])
})

test('窄屏单指滑动和双指缩放互不触发额外翻页',async({page,context})=>{
  await page.setViewportSize({width:390,height:844})
  const {read,stable,xy,body,errors}=await start(page,{opening:180})
  const session=await context.newCDPSession(page)
  await session.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
  const touch=(type:'touchStart'|'touchMove'|'touchEnd'|'touchCancel',...points:number[])=>
    session.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((u,id)=>{
      const [x,y]=xy(u,.51)
      return {x,y,id}
    })})
  await stable(0)
  await touch('touchStart',.82);await touch('touchMove',.62);await touch('touchMove',.28)
  await touch('touchEnd')
  await stable(1)
  await touch('touchStart',.23);await touch('touchMove',.56);await touch('touchCancel')
  await stable(1)
  await touch('touchStart',.55,.82);await touch('touchMove',.45,.92)
  await touch('touchEnd')
  await expect.poll(()=>body.evaluate(()=>(window as Studio).studioRemember().zoom)).toBeGreaterThan(1.6)
  expect(await body.evaluate(()=>(window as Studio).studioRemember().panX)).toBeLessThan(-.5)
  expect(await read()).toMatchObject({target:1,settled:1,held:false})
  expect(errors).toEqual([])
})
