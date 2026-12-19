import {describe,expect,it} from 'vitest'
import {bindingThickness,boundLeaves,fitBinding,pageArtBox,stackScale} from '../src/core/binding'
import {defaults,parseConfig} from '../src/core/schema'
import {edit,history,undo} from '../src/core/workspace'

describe('原版短书装订',()=>{
  it('正反两面共享一张纸，前后环衬不占页码',()=>{
    expect(boundLeaves(12)).toBe(8)
    expect(bindingThickness(11,2.5)).toBe(bindingThickness(12,2.5))
    expect(bindingThickness(13,2.5)).toBeGreaterThan(defaults.thickness)
    expect(defaults.thickness).toBe(8.83)
  })
  it('书芯厚度随页数和封面板自动更新，支持撤销和手动厚度',()=>{
    const h=edit(history(defaults),{...defaults,pageCount:40})
    expect(h.present.thickness).toBe(11.07)
    expect(undo(h).present.thickness).toBe(defaults.thickness)
    expect(fitBinding({...defaults,boardThickness:3}).thickness).toBe(9.83)
    expect(parseConfig({...defaults,autoThickness:false,thickness:32}).thickness).toBe(32)
    expect(parseConfig({version:1,thickness:32,pageCount:12}).thickness).toBe(8.83)
    expect(parseConfig({version:1,thickness:24,pageCount:12}).thickness).toBe(24)
  })
  it('相同板间距下增减页数不会改变渲染书芯的总厚度',()=>{
    for(let pageCount=2;pageCount<=40;pageCount++){
      const c=fitBinding({...defaults,pageCount})
      const core=stackScale(c)*boundLeaves(pageCount)*c.thickness
      expect(core/(c.thickness-2*c.boardThickness)).toBeCloseTo(.751394*170*27.71/22.71)
    }
  })
  it('横图、竖图均保持比例，装订边左右交替',()=>{
    for(const [width,height] of [[240,960],[960,240],[768,1024]]){
      const right=pageArtBox(0,900,1200,width,height),left=pageArtBox(1,900,1200,width,height)
      expect(right.w/right.h).toBeCloseTo(width/height)
      expect(right.x).toBeGreaterThan(left.x)
      expect(right.x+left.x+right.w).toBeCloseTo(900)
      expect(right.y).toBeGreaterThan(0)
      expect(right.y+right.h).toBeLessThan(1200)
    }
  })
})
