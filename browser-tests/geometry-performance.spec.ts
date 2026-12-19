import {choose} from './select-helper'
import {test,expect} from '@playwright/test'
import {writeFile} from 'node:fs/promises'
const config=(c:Record<string,unknown>)=>({name:'extreme.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,...c}))})
test('极端薄厚书半开合、书脊接缝及阅读方向真实截图',async({page},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/?legacy');const host=page.locator('.canvas-host');await expect(host.locator('canvas')).toBeVisible({timeout:15000});const input=page.locator('input[type=file][accept=".json,application/json"]');const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
 for(const [name,width,height,thickness,boardThickness] of [['thin',90,120,8,3],['thick',90,320,80,3]] as const){
  for(const angle of [0,95,135,180]){await input.setInputFiles(config({width,height,thickness,boardThickness,pageCount:40,pageIndex:10,opening:angle,coverFlex:1,pageCoupling:1,pageBleed:0}));await expect(page.locator('footer [role=status]')).toContainText('项目已导入');await expect(page.getByRole('spinbutton',{name:'总厚度 数值'})).toHaveValue(String(thickness));await page.waitForTimeout(250);expect(Number(await host.getAttribute('data-fit-distance'))).toBeGreaterThan(thickness===80?5:2);await page.screenshot({path:info.outputPath(`${name}-${angle}.png`)})}
  await choose(page.getByRole('combobox',{name:'视口方向'}),'side');await expect(host).toHaveAttribute('data-page-ready','true');await page.screenshot({path:info.outputPath(`${name}-side.png`)});await page.getByRole('button',{name:'重置视角'}).click()
 }
 expect(errors).toEqual([])
})
test('真实拖动采集有限样本，并在相机旋转后继续阅读',async({page},info)=>{
 await page.goto('/?legacy&perf=1');const host=page.locator('.canvas-host');await expect(host.locator('canvas')).toBeVisible({timeout:15000});await page.getByRole('button',{name:'打开书籍',exact:true}).click();await expect(host).toHaveAttribute('data-page-ready','true',{timeout:20000});const point=JSON.parse((await host.getAttribute('data-right-pick'))!) as [number,number],box=(await host.boundingBox())!;await page.mouse.move(...point);await page.mouse.down();await page.mouse.move(point[0]-box.width*.23,point[1],{steps:16});await expect.poll(async()=>Number(await host.getAttribute('data-page-progress'))).toBeGreaterThan(.2);await page.mouse.up();await expect(host).toHaveAttribute('data-page-index','1',{timeout:20000});await expect(host).toHaveAttribute('data-page-turn','idle');const stats=JSON.parse((await host.getAttribute('data-perf'))!);expect(stats.cpuFrame.n).toBeGreaterThan(0);expect(stats.cpuPick.n).toBeGreaterThan(0);expect(stats.inputToSubmit.n).toBeGreaterThan(0);await writeFile(info.outputPath('render-perf.json'),JSON.stringify({renderer:await host.getAttribute('data-perf-renderer'),gpuSupported:await host.getAttribute('data-perf-gpu-supported'),...stats},null,2));await page.getByRole('button',{name:'旋转视角'}).click();await choose(page.getByRole('combobox',{name:'视口方向'}),'side');await page.getByRole('button',{name:'返回翻页'}).click();await page.getByRole('button',{name:'下一页',exact:true}).click();await expect(host).toHaveAttribute('data-page-index','2',{timeout:55000})
})

test('半开时修改总页数，封面支撑与按新页数建模一致',async({page})=>{
 await page.goto('/?legacy')
 await expect(page.locator('.canvas-host canvas')).toBeVisible({timeout:15000})
 const result=await page.evaluate(async()=>{
  const {createBook}=await import('/src/core/book.ts')
  const {defaults}=await import('/src/core/schema.ts')
  const initial={...defaults,width:150,thickness:40,pageIndex:6,pageCount:12,coverFlex:1}
  const changed={...initial,pageCount:40}
  const live=createBook(initial,()=>{}),fresh=createBook(changed,()=>{})
  try{
   const pose=(book:typeof live)=>[book.hinge.position.z,...book.readingFrameMeshes.slice(0,2).flatMap(
    (mesh:any)=>mesh.skeleton.bones.map((bone:any)=>bone.rotation.y)
   )]
   live.setOpening(100)
   fresh.setOpening(100)
   const before=pose(live)
   live.updateAppearance(changed)
   live.setReading(changed.pageIndex,[])
   return {before,after:pose(live),expected:pose(fresh)}
  }finally{live.dispose();fresh.dispose()}
 })
 expect(result.before).not.toEqual(result.expected)
 expect(result.after).toEqual(result.expected)
})

test('三张和六张纸在正反向翻动时保持截面顺序',async({page})=>{
 await page.goto('/?legacy')
 await expect(page.locator('.canvas-host canvas')).toBeVisible({timeout:15000})
 const sample=await page.evaluate(async()=>{
  const {createBook}=await import('/src/core/book.ts')
  const {defaults}=await import('/src/core/schema.ts')
  const {orderedProgress}=await import('/src/core/pageWindow.ts')
  let pairs=0
  for(const thickness of [8,32,80]){
   const book=createBook({...defaults,thickness},()=>{})
   try{
    book.setOpening(180)
    for(const direction of [1,-1])for(const size of [3,6])for(let i=0;i<=40;i++){
     let progress=i/40
     const leaves=Array.from({length:size},(_,slot)=>{
      if(slot)progress=orderedProgress(progress,progress)
      return {direction,progress}
     })
     book.setReading(direction===1?0:size,leaves)
     const result=book.collisionSample()
     if(result.crossings)return {thickness,direction,size,i,crossings:result.crossings}
     pairs+=result.pairs
    }
   }finally{book.dispose()}
  }
  return {pairs}
 })
 expect(sample).toEqual({pairs:3*2*41*3*(3+15)})
})
