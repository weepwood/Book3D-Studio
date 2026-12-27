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
    deferIn:(ms:number)=>budget.defer(time+ms),
    frame:(seconds:number,active=true)=>budget.apply(gl,time+=seconds*1000,seconds,active)}
}
describe('temporary motion resolution',()=>{
  it('keeps the first draw sharp after a very slow startup and paces only the initial burst',()=>{
    const {budget,frame,gl,writes,deferIn}=screen()
    budget.firstDraw(810)
    frame(0,false)
    expect(deferIn(5)).toBe(false)
    frame(.01)
    expect(writes).toEqual([])
    // Waiting for our own deadline should not count as a 50 ms
    // scheduling stall. At reduced size, draw every available pose.
    expect(deferIn(25)).toBe(true)
    expect(deferIn(50)).toBe(false)
    frame(.05)
    expect(deferIn(8)).toBe(false)
    expect(budget.original(gl)).toBe(2)
    for(let i=0;i<5;i++)frame(.017)
    expect(writes).toEqual([1.28])
    frame(.01,false)
    expect(writes).toEqual([1.28,2])
    for(let i=0;i<10;i++)frame(1/120)
    expect(writes).toEqual([1.28,2])
  })
  it('bypasses pacing once the buffer shrinks, including on another very long frame',()=>{
    const {budget,frame,deferIn}=screen()
    budget.firstDraw(650)
    frame(.01)
    expect(deferIn(16)).toBe(true)
    frame(.033)
    for(const dt of [.25,.25,.01,.02,.01]){
      expect(deferIn(5)).toBe(false)
      frame(dt)
    }
    frame(.01,false)
    expect(deferIn(5)).toBe(false)
    frame(.01)
    expect(deferIn(5)).toBe(true)
  })
  it('leaves normal startup alone, then protects against a burst after repeated stalls',()=>{
    const {budget,frame,deferIn,writes}=screen()
    budget.firstDraw(90)
    frame(.017)
    expect(deferIn(5)).toBe(false)
    frame(.24)
    expect(deferIn(5)).toBe(false)
    expect(writes).toEqual([])
    frame(.21)
    expect(deferIn(8)).toBe(false)
    // A grab interrupts the automatic turn. Its full-size frame must
    // also clear the old deadline before the next movement starts.
    frame(.011,false)
    expect(deferIn(2)).toBe(false)
    frame(.01)
    expect(writes).toEqual([1.28,2])
    expect(deferIn(8)).toBe(true)
    frame(.05)
    expect(writes).toEqual([1.28,2,1.28])
  })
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
