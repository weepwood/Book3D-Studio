import {test,expect} from '@playwright/test'
import {choose} from './select-helper'

test('封面工艺切换、入场中断、阅读俯仰与闭合回位',async({page},info)=>{
 const errors:string[]=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error'&&/WebGLProgram|shader error|VALIDATE_STATUS/i.test(m.text()))errors.push(m.text())})
 await page.goto('/?legacy&quality=full')
 const host=page.locator('.canvas-host')
 await expect(host).toHaveAttribute('data-presentation-phase','rest',{timeout:15000})
 await page.locator('.left').getByRole('button',{name:/材质/}).click()
 const trigger=page.getByRole('combobox',{name:'封面质感'})
 for(const finish of ['matte','gloss','cloth']){
   await choose(trigger,finish)
   await host.screenshot({path:info.outputPath(finish+'.png')})
 }
 const open=page.getByRole('button',{name:'打开书籍',exact:true})
 const close=page.getByRole('button',{name:'闭合书籍',exact:true})
 await open.click()
 await expect(host).toHaveAttribute('data-presentation-phase','travel')
 await close.click()
 await expect(host).toHaveAttribute('data-presentation-phase','rest')
 await open.click()
 await expect(host).toHaveAttribute('data-presentation-phase','cover')
 await expect(host).toHaveAttribute('data-page-ready','true',{timeout:12000})
 const b=(await host.boundingBox())!
 await page.mouse.move(b.x+b.width*.55,b.y+b.height*.33)
 await expect.poll(async()=>Number(await host.getAttribute('data-read-pitch'))).toBeGreaterThan(1)
 await page.mouse.move(2,2)
 await expect(host).toHaveAttribute('data-read-pitch','0')
 await close.click()
 await expect(host).toHaveAttribute('data-presentation-phase','rest')
 expect(errors).toEqual([])
})
