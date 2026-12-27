import {expect,test} from '@playwright/test'
import {choose} from './select-helper'

test('阅读视角在临时旋转后恢复，重置清除缩放',async({page})=>{
  await page.goto('/')
  const body=page.frameLocator('iframe').locator('body')
  await expect(body.locator('canvas').first()).toBeVisible({timeout:20000})
  await expect(page.locator('.original-status')).toHaveCount(0,{timeout:20000})
  const pose=()=>body.evaluate(()=> (window as Window & {
    studioRemember:()=>{zoom:number,view:string,orbit:boolean}
  }).studioRemember())
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('打开书籍').click()
  await button('放大视图').click()
  await expect.poll(pose).toMatchObject({zoom:1.2,orbit:false})
  await button('旋转视角').click()
  await choose(page.getByRole('combobox',{name:'视口方向'}),'back')
  await expect.poll(pose).toMatchObject({view:'back',orbit:true})
  await button('缩小视图').click()
  await button('返回翻页').click()
  await expect.poll(pose).toMatchObject({zoom:1.2,view:'perspective',orbit:false})
  await button('重置视角').click()
  await expect.poll(pose).toMatchObject({zoom:1,orbit:false})
  for(const width of [320,390,640,900,1360]){
    await page.setViewportSize({width,height:820})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    for(const selector of ['.viewport-top','.viewport-bottom']){
      const fits=await page.locator(selector).evaluate(bar=>{
        const bounds=bar.parentElement!.getBoundingClientRect()
        return Array.from(bar.querySelectorAll('button')).every(btn=>{
          const rect=btn.getBoundingClientRect()
          return rect.left>=bounds.left && rect.right<=bounds.right && rect.width>=24
        })
      })
      expect(fits,selector+' at '+width).toBe(true)
    }
  }
})
