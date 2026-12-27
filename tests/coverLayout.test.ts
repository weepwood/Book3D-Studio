import {expect,it} from 'vitest'
import {defaults,parseConfig} from '../src/core/schema'
import {titleLayout} from '../src/core/coverLayout'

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
