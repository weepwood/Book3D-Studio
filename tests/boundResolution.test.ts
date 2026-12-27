import {describe,it,expect} from 'vitest'
import {Vector2,type WebGLRenderer} from 'three'
import {MotionResolution} from '../src/editor/bound/resolution'

function screen(){
  const budget=new MotionResolution(new Vector2())
  let dpr=2,time=10000
  const writes:number[]=[]
  const gl={
    getPixelRatio:()=>dpr,
    getSize:(v:Vector2)=>v.set(720,560),
    setDrawingBufferSize:(w:number,h:number,ratio:number)=>{
      expect([w,h]).toEqual([720,560])
      writes.push(ratio)
      dpr=ratio
    }
  } as WebGLRenderer
  return {budget,gl,writes,resize:(ratio:number)=>{dpr=ratio},
    frame:(seconds:number,active=true)=>budget.apply(gl,time+=seconds*1000,seconds,active)}
}
describe('temporary motion resolution',()=>{
  it('ignores a single stalled frame, a steady 30 Hz screen and idle time',()=>{
    const {frame,writes}=screen()
    frame(.2)
    for(let i=0;i<80;i++)frame(1/30)
    frame(60,false)
    expect(writes).toEqual([])
  })
  it('uses one temporary buffer during a slow turn and restores DPR when held or settled',()=>{
    const {frame,writes,gl,budget}=screen()
    for(let i=0;i<8;i++)frame(.12)
    expect(budget.constrained).toBe(true)
    expect(writes).toEqual([1.28])
    expect(budget.original(gl)).toBe(2)
    frame(.01,false)
    expect(budget.constrained).toBe(false)
    expect(writes).toEqual([1.28,2])
    frame(7,false)
    frame(.01)
    expect(writes).toHaveLength(2)
  })
  it('picks up a new display ratio and recovers after sustained fast frames',()=>{
    const {frame,writes,resize,gl,budget}=screen()
    for(let i=0;i<4;i++)frame(.05)
    resize(1)
    for(let i=0;i<25;i++)frame(.016)
    expect(budget.original(gl)).toBe(1)
    frame(.016,false)
    frame(.016)
    expect(writes).toEqual([1.56,.78,1])
  })
})
