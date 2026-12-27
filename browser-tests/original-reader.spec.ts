import {test,expect} from '@playwright/test'
import {choose} from './select-helper'

const legacyScript=/\/(?:src\/core\/runtime\.ts|assets\/(?:runtime|three-core|three-renderer)-[^/]+\.js)(?:\?.*)?$/

test('原版书本在 Studio 内独立运行并同步页码',async({page})=>{
  const errors:string[]=[]
  const legacy:string[]=[]
  page.on('request',request=>{if(legacyScript.test(request.url()))legacy.push(request.url())})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',response=>{if(response.status()>=400)errors.push(response.url())})
  await page.goto('/')
  const reader=page.frameLocator('iframe[title="原版 3D 书本"]')
  await expect(reader.locator('canvas').first()).toBeVisible({timeout:20000})
  await expect(page.locator('.canvas-host')).toHaveCount(0)
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:20000})
  await page.locator('.viewport-bottom button').first().click()
  await expect(page.locator('.page-counter')).toHaveText('1 / 12')
  await page.locator('.viewport-bottom [aria-label="下一页"]').click()
  await expect(page.locator('.page-counter')).toHaveText('2–3 / 12')
  await reader.locator('body').press('ArrowRight')
  await expect(page.locator('.page-counter')).toHaveText('4–5 / 12')
  await page.locator('.viewport-bottom button').first().click()
  await expect(page.locator('.page-counter')).toHaveCount(0)
  expect(legacy).toEqual([])
  expect(errors).toEqual([])
})

test('只加载当前封面的纹理，改用纸面后仍能切回布面',async({page})=>{
  const textures:string[]=[],errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',request=>{
    const name=new URL(request.url()).pathname.match(/\/shared\/([\w-]+)\.ktx2$/)?.[1]
    if(name)textures.push(name)
  })
  await page.goto('/')
  const body=page.frameLocator('iframe').locator('body')
  async function ready(finish:string){
    await expect(body.locator('canvas').first()).toBeVisible({timeout:25000})
    await expect(page.locator('.original-status')).toHaveCount(0,{timeout:25000})
    await expect.poll(()=>body.evaluate(()=>{
      type Reader={studioDriver?:{c:{finish:string},cover?:{
        material:{uniforms:{bumpMapBase:{value:{image:{width:number}}}}}
      },snapshot:()=>{idle:boolean}}}
      const d=(window as Window&Reader).studioDriver
      return d?.snapshot().idle&&d.cover&&d.cover.material.uniforms.bumpMapBase.value.image.width>512?d.c.finish:null
    })).toBe(finish)
  }
  await ready('cloth')
  expect(textures).toContain('bump_buckram')
  expect(textures).not.toContain('bump_paper')
  await page.getByText('材质',{exact:true}).first().click()
  const trigger=page.getByRole('combobox',{name:'封面质感'})
  for(const finish of ['matte','gloss','cloth']){
    await choose(trigger,finish)
    await ready(finish)
  }
  expect(textures.filter(t=>t==='bump_paper')).toHaveLength(1)
  expect(textures).not.toContain('diffuse_overlay')
  expect(errors).toEqual([])
})

test('纹理解码器加载失败后可以从原跨页重试并继续翻页',async({page})=>{
  const decoder='**/press/basis/basis_transcoder.wasm'
  let failures=0
  await page.addInitScript(()=>{
    if(window===top)localStorage.setItem('book3d.config',JSON.stringify({version:1,opening:180,pageIndex:2}))
  })
  await page.route(decoder,route=>{
    failures++
    return route.fulfill({status:503,headers:{'cache-control':'no-store'},body:'unavailable'})
  })
  await page.goto('/')
  const retry=page.getByRole('button',{name:'重试预览'})
  await expect(retry).toBeVisible({timeout:20000})
  expect(failures).toBeGreaterThan(0)
  await page.unroute(decoder)
  await retry.click()
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:25000})
  await expect(page.locator('.page-counter')).toHaveText('4–5 / 12')
  await page.frameLocator('iframe').locator('body').press('ArrowRight')
  await expect(page.locator('.page-counter')).toHaveText('6–7 / 12',{timeout:15000})
})

test('旧版渲染器单独加载，分包不可用时能重新加载',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  let offline=true,unavailable=0
  const retry=page.getByRole('button',{name:'重新加载'})
  await page.route(legacyScript,route=>{
    if(offline)return route.abort()
    unavailable++
    return route.fulfill({status:503,headers:{'cache-control':'no-store'},body:'Temporary failure'})
  })
  await page.goto('/?legacy')
  await expect(page.getByRole('alert')).toContainText('旧版阅读器加载失败')
  // The production build used to preload failed chunks, leaving WebKit
  // with the same error on reload even after the connection recovered.
  const hints=await page.locator('link[rel="modulepreload"]').evaluateAll(links=>links.map(link=>(link as HTMLLinkElement).href))
  expect(hints.filter(href=>legacyScript.test(href))).toEqual([])
  offline=false
  await retry.click()
  await expect.poll(()=>unavailable).toBeGreaterThan(0)
  await expect(page.getByRole('alert')).toContainText('旧版阅读器加载失败')
  await page.unroute(legacyScript)
  await retry.click()
  await expect(page.locator('.canvas-host canvas').first()).toBeVisible({timeout:25000})
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('原书演示使用本地模型和原始扫描页',async({page})=>{
  const assets:string[]=[]
  page.on('response',r=>{if(r.ok())assets.push(r.url())})
  await page.goto('/press/index.html')
  await page.getByText('打开书籍').click()
  await expect.poll(()=>assets.some(url=>url.endsWith('/3d/book.glb'))).toBeTruthy()
  await expect.poll(()=>assets.some(url=>url.includes('Nomad%20Letters/page-')),{timeout:15000}).toBeTruthy()
  await expect(page.locator('nav span')).toHaveText('85 / 170')
  await page.getByText('下一页').click()
  await expect(page.locator('nav span')).toHaveText('86 / 170')
})

test('项目封面、视角和 PNG 使用同一个原版画布',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('/')
  const canvas=page.frameLocator('iframe[title="原版 3D 书本"]').locator('canvas').first()
  await expect(canvas).toBeVisible({timeout:20000})
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:20000})
  const dimensions=()=>canvas.evaluate((el:HTMLCanvasElement)=>[el.width,el.height])
  const before=await dimensions()
  const png=async()=>{
    const result=page.waitForEvent('download',{timeout:15000})
    await page.getByRole('button',{name:'保存 PNG'}).click()
    const download=await result
    expect(download.suggestedFilename()).toBe('book.png')
    const chunks:Buffer[]=[]
    for await(const chunk of await download.createReadStream())chunks.push(chunk)
    const bytes=Buffer.concat(chunks)
    expect(bytes.toString('ascii',1,4)).toBe('PNG')
    const pixels=await page.evaluate(async encoded=>{
      const img=new Image()
      img.src='data:image/png;base64,'+encoded
      await img.decode()
      const c=document.createElement('canvas')
      c.width=img.width;c.height=img.height
      const ctx=c.getContext('2d')!
      ctx.drawImage(img,0,0)
      return {edge:Math.max(img.width,img.height),corner:Array.from(ctx.getImageData(0,0,1,1).data),
        center:ctx.getImageData(img.width/2,img.height/2,1,1).data[3]}
    },bytes.toString('base64'))
    expect(await dimensions()).toEqual(before)
    return pixels
  }
  await page.getByLabel('视口方向').click()
  await page.locator('[data-option-value="front"]').click()
  await page.getByText('材质',{exact:true}).first().click()
  await page.locator('.right input[maxlength="160"]').first().fill('A new edition')
  await page.getByText('场景',{exact:true}).first().click()
  await page.getByLabel('PNG 分辨率').click()
  await page.locator('[data-option-value="2"]').click()
  const solid=await png()
  expect(solid.edge).toBe(Math.min(4096,Math.max(...before)*2))
  expect(solid.corner).toEqual([233,231,223,255])
  await page.getByLabel('PNG 分辨率').click()
  await page.locator('[data-option-value="0"]').click()
  const edge=page.getByLabel('导出最长边 数值')
  await edge.fill('1200')
  await edge.press('Enter')
  await page.getByLabel('透明背景',{exact:false}).check()
  const clear=await png()
  expect(clear.edge).toBe(1200)
  expect(clear.corner[3]).toBe(0)
  expect(clear.center).toBe(255)
  expect(errors).toEqual([])
})

test('短书自动厚度与窄视口跨页边界',async({page})=>{
  await page.setViewportSize({width:900,height:850})
  await page.goto('/')
  const thickness=page.getByLabel('总厚度 数值')
  await expect(thickness).toHaveValue('8.83')
  await page.getByText('内页',{exact:true}).first().click()
  const count=page.getByLabel('内页数量 数值')
  await count.fill('40')
  await count.press('Enter')
  await page.getByText('模型',{exact:true}).first().click()
  await expect(thickness).toHaveValue('11.07')
  await page.getByLabel('撤销',{exact:true}).click()
  await expect(thickness).toHaveValue('8.83')
  const reader=page.frameLocator('iframe[title="原版 3D 书本"]')
  await expect(reader.locator('canvas').first()).toBeVisible({timeout:20000})
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:20000})
  await page.locator('.viewport-bottom button').first().click()
  await reader.locator('body').evaluate(async()=>{
    const w=window as Window & {studioCoverProgress?:{current:number}}
    while(w.studioCoverProgress?.current!==1)await new Promise(requestAnimationFrame)
  })
  await page.locator('.viewport-bottom [aria-label="下一页"]').click()
  await expect(page.locator('.page-counter')).toHaveText('2–3 / 12')
  await expect.poll(()=>reader.locator('body').evaluate(async()=>{
    const w=window as Window & {studioCapture:(scale:number,transparent:boolean,edge:number)=>Promise<Blob>}
    const image=await createImageBitmap(await w.studioCapture(1,true,640))
    const canvas=document.createElement('canvas')
    canvas.width=image.width
    canvas.height=image.height
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(image,0,0)
    image.close()
    const {width,height}=canvas
    const pixels=ctx.getImageData(0,0,width,height).data
    let left=width,right=0
    for(let i=3;i<pixels.length;i+=4){
      if(pixels[i]<128)continue
      const x=(i>>2)%width
      left=Math.min(left,x)
      right=Math.max(right,x)
    }
    return left>4&&left<width*.23&&right<width-5&&right>width*.77
  }),{timeout:12000}).toBe(true)
})

test('损坏的项目图片不会替换当前项目',async({page})=>{
  await page.goto('/')
  await expect(page.locator('main')).toHaveAttribute('aria-busy','false',{timeout:15000})
  const width=page.getByRole('spinbutton',{name:'宽度 数值'})
  const original=await width.inputValue()
  for(const key of ['coverImage','pageImages']){
    const bad='data:image/png;base64,AAAA'
    const config={version:1,width:240,[key]:key==='coverImage'?bad:[bad]}
    await page.locator('input[accept=".json,application/json"]').setInputFiles({
      name:'broken.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(config))
    })
    await expect(page.locator('footer [role=status]')).toContainText(key==='coverImage'?'封面图片损坏':'第 1 页图片损坏')
    await expect(width).toHaveValue(original)
  }
})
