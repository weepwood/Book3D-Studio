import {expect,it} from 'vitest'
import {defaults,parseConfig} from '../src/core/schema'
import {coverType,titleLayout} from '../src/core/coverLayout'

it('旧项目维持素面封面，新项目允许开关装饰',()=>{
  expect(parseConfig({version:1}).ornament).toBe(false)
  expect(parseConfig(defaults).ornament).toBe(true)
  expect(parseConfig({...defaults,ornament:false}).ornament).toBe(false)
  expect(()=>parseConfig({...defaults,ornament:'false'})).toThrow()
})

it('中文与超长单词不会在第六行截断',()=>{
  const title='书籍设计'.repeat(40)
  const {lines,step}=titleLayout(title,800,480,t=>Array.from(t).length*100)
  expect(lines.join('')).toBe(title)
  expect(lines.every(line=>line.length<=8)).toBe(true)
  expect(lines.length*step).toBeLessThanOrEqual(480*.38+.001)
})

it('短英文标题按单词换行',()=>{
  expect(titleLayout('The Art of Making',10,1500,t=>t.length).lines).toEqual(['The Art of','Making'])
})

it('在横版与竖版封面上分离副标题、标题、线饰和作者',()=>{
  const measure=(px:number,text:string)=>Array.from(text).reduce((w,char)=>w+px*(char.charCodeAt(0)>127?1:.57),0)
  for(const h of [492,632,1502,3641])for(const ornament of [true,false]){
    for(const title of ['Modern Systems','书籍装帧与城市记忆'.repeat(20),'M'.repeat(160)]){
      const {font,first,unit,width,step,lines}=coverType(title,1024,h,ornament,measure)
      const bottom=first+(lines.length-1)*step+font*.5
      expect(lines.join('').replaceAll(' ','')).toBe(title.replaceAll(' ',''))
      expect(lines.every(line=>measure(font,line)<=width)).toBe(true)
      expect(first-font*.5).toBeGreaterThan(h*.17+21*unit)
      expect(bottom).toBeLessThan(ornament?h*(.665-.103):h*.84-20*unit)
    }
  }
})
