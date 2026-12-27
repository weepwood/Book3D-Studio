import {describe,expect,it} from 'vitest'
import {LeafMotion} from '../src/core/bound/motion'
import {grabPath,gripWidth,releaseSpeed} from '../src/core/bound/grab'
import {defaults} from '../src/core/schema'

function invariant(m:LeafMotion){
  const spans=m.spans(defaults.pageCoupling)
  let edge=0,progress=1
  for(const span of spans){
    if(span.lo!==edge||span.hi<=edge||span.progress>progress||span.progress<0)throw Error(JSON.stringify(spans))
    edge=span.hi
    progress=span.progress
  }
  expect(edge).toBe(m.leaves)
  expect(m.opening).toBeGreaterThanOrEqual(0)
  expect(m.opening).toBeLessThanOrEqual(1)
}
function settle(m:LeafMotion,dt=1/60,duration=.85){
  let elapsed=0
  while(m.busy&&elapsed<5){
    m.tick(dt,duration)
    elapsed+=dt
    invariant(m)
  }
  expect(m.busy).toBe(false)
  expect(m.turn).toBeUndefined()
  expect(m.target).toBe(m.settled)
  return elapsed
}
describe('embedded reading motion',()=>{
  it('does not skip a fast turn after a long frame, and respects normal refresh rates',()=>{
    for(const duration of [.3,.85,2]){
      const m=new LeafMotion(40,0,180)
      m.sync(40,1,180,duration)
      const exact=new LeafMotion(40,0,180)
      exact.sync(40,1,180,duration)
      for(const dt of [1/30,1/60,1/120]){
        m.stepFrame(dt,duration)
        exact.tick(dt,duration)
        expect(m.turn?.p).toEqual(exact.turn?.p)
      }
      let n=0
      while(m.busy&&n++<40){
        const before=m.split
        m.stepFrame(.48,duration)
        expect(m.split-before).toBeLessThan(.25)
      }
      expect(m.settled).toBe(1)
    }
  })

  it('catches up during sustained stalls without losing the midway pose or skipping queued pages',()=>{
    for(const duration of [.3,.85,1.6,2]){
      const m=new LeafMotion(40,0,180)
      m.sync(40,1,180,duration)
      let n=0,mid=0
      while(m.busy&&n++<20){
        const before=m.split
        m.stepFrame(.48,duration,true)
        if(m.turn&&Math.abs(m.turn.p-.5)<.14)mid++
        expect(m.split-before).toBeLessThan(.25)
      }
      expect(mid).toBeGreaterThan(0)
      expect(n).toBeLessThanOrEqual(Math.max(6,Math.ceil(duration*6))+1)
      expect(m.settled).toBe(1)
    }
    const m=new LeafMotion(40,0,0)
    m.sync(40,0,180,.3)
    m.tick(.81,.3)
    m.sync(40,1,180,.3)
    m.stepFrame(.5,.3,true)
    expect(m.opening).toBe(1)
    expect(m.turn?.p).toBeGreaterThan(0)
    expect(m.turn?.p).toBeLessThan(.08)
  })

  it('recovers time only on slow frames and limits the acceleration near mid-turn',()=>{
    for(const dir of [-1,1])for(const duration of [.3,.85,2]){
      const move=()=>{
        const m=new LeafMotion(12,2,180)
        m.sync(12,2+dir,180,duration)
        return m
      }
      const plain=move(),catching=move()
      for(const m of [plain,catching])m.stepFrame(.48,duration)
      const clock=(m:LeafMotion)=>m.turn!.travel!.elapsed
      const initial=clock(plain)
      plain.stepFrame(.016,duration)
      expect(clock(plain)).toBeCloseTo(initial+.016,12)
      catching.stepFrame(.016,duration,true)
      expect(clock(catching)).toBeGreaterThan(clock(plain))
      expect(clock(catching)-initial).toBeLessThan(2*.016)
      let mid=0
      while(catching.busy){
        const s=catching.split,before=clock(catching)
        catching.stepFrame(.016,duration,true)
        expect(Math.abs(catching.split-s)).toBeLessThan(.25)
        if(Math.abs(before/duration-.5)<.05){
          mid++
          expect(clock(catching)-before).toBeLessThanOrEqual(1.16*.016)
        }
      }
      expect(mid).toBeGreaterThan(0)
      expect(catching.settled).toBe(2+dir)
    }
  })
  it('drops stalled time on a pause or a fresh clock and never advances the next sheet with it',()=>{
    for(const how of ['pause','clock']){
      const m=new LeafMotion(12,0,180)
      m.sync(12,1,180,.85)
      m.stepFrame(.6,.85,true)
      const previous=m.turn!.travel!.elapsed
      if(how==='pause'){
        expect(m.pause()).toBe(true)
        m.resume()
      }else m.stepFrame(0,.85,true)
      m.stepFrame(.016,.85,true)
      expect(m.turn!.travel!.elapsed-previous).toBeCloseTo(.016,10)
    }
    const m=new LeafMotion(12,0,0)
    m.sync(12,0,180,.85)
    m.sync(12,1,180,.85)
    m.tick(.67,.85)
    m.stepFrame(.5,.85,true)
    expect(m.opening).toBeLessThan(1)
    m.stepFrame(.014,.85,true)
    expect(m.opening).toBe(1)
    expect(m.turn!.travel!.elapsed).toBeCloseTo(.67+.82/6+.014-.82,10)
    expect(m.settled).toBe(0)
  })
  it('moves one contiguous packet with identical timing at different refresh rates',()=>{
    for(const hz of [12,30,60,120,144]){
      for(const duration of [.3,.85,2]){
        const m=new LeafMotion(39,2,180)
        m.sync(39,17,180,duration)
        const frames=Math.round(duration*hz*.5)
        m.tick(frames/hz,duration)
        expect(m.spans(.3).map(s=>[s.lo,s.hi])).toEqual([[0,3],[3,18],[18,22]])
        expect(m.turn?.p).toBeCloseTo(.5,0)
        const elapsed=frames/hz+settle(m,1/hz,duration)
        expect(elapsed).toBeLessThanOrEqual(duration+1/hz+1e-8)
        expect(m.settled).toBe(17)
      }
    }
  })
  it('preserves position on reversal, changes target while turning and converges',()=>{
    const m=new LeafMotion(40,1,180)
    m.sync(40,13,180,.85)
    m.tick(.33,.85)
    const before=m.spans(.45)
    m.sync(40,0,180,.85)
    expect(m.spans(.45)).toEqual(before)
    for(let i=0;i<120;i++){
      m.sync(40,i*7%21,180,.85)
      m.tick(1/48,.85)
      invariant(m)
    }
    m.sync(40,7,180,.85)
    settle(m)
    expect(m.settled).toBe(7)
  })
  it('cancels a held sheet, accepts a flick and permits grabbing it again',()=>{
    const m=new LeafMotion(12,0,180)
    expect(m.grab(-1,1)).toBe(false)
    m.grab(1,.9);m.scrub(.85,3)
    expect(m.release(true,.85)).toBe(0)
    settle(m)
    expect(m.settled).toBe(0)
    m.grab(1,-.5);m.scrub(.32,3)
    expect(m.release(false,.85)).toBe(1)
    m.tick(.1,.85)
    const p=m.turn?.p
    expect(m.grab(1,-.8)).toBe(true)
    expect(m.turn?.p).toBe(p)
    m.scrub(.28,0)
    expect(m.release(false,.85)).toBe(0)
    settle(m)
  })
  it('holds a moving sheet in place, preserving the queued jump until release or a new drag',()=>{
    const m=new LeafMotion(40,2,180)
    expect(m.pause()).toBe(false)
    m.hint(1,-1,.15)
    m.tick(.2,.85)
    m.sync(40,3,180,.85)
    m.tick(.08,.85)
    m.sync(40,15,180,.85)
    const before=m.spans(.45)
    expect(m.pause()).toBe(true)
    expect(m.busy).toBe(false)
    m.tick(3,.85)
    expect(m.spans(.45)).toEqual(before)
    m.resume()
    settle(m)
    expect(m.settled).toBe(15)
    m.sync(40,2,180,.85)
    m.tick(.48,.85)
    const pos=m.turn!.p
    expect(m.pause()).toBe(true)
    m.tick(1,.85)
    m.grab(-1,.5)
    expect(m.paused).toBe(false)
    expect(m.turn!.p).toBe(pos)
    m.scrub(.92,0)
    m.release(false,.85)
    settle(m)
    expect(m.settled).toBe(15)
  })
  it('does not strand a raised corner on release, cancellation or a tap',()=>{
    for(const choice of ['release','cancel','tap','leave']){
      const m=new LeafMotion(12,3,180)
      m.hint(1,-.8,.18)
      m.tick(.1,.85)
      m.holdCorner(1,-.79)
      expect(m.busy).toBe(false)
      if(choice==='tap'||choice==='leave'){
        m.hint(0,0,0)
        if(choice==='tap')m.sync(12,4,180,.85)
      }else{
        m.grab(1,-.79)
        m.scrub(.67,0)
        m.release(choice==='cancel',.85)
      }
      expect(m.busy).toBe(true)
      settle(m)
      expect(m.settled).toBe(choice==='tap'||choice==='release'?4:3)
      expect(m.spans(0)).toHaveLength(2)
    }
  })
  it('releases hover at either boundary and keeps both endpapers',()=>{
    for(const i of [0,1,2]){
      const m=new LeafMotion(3,i,180)
      m.hint(i===2?-1:1,.9,.2);settle(m)
      expect(m.spans(.45)).toHaveLength(3)
      m.hint(0,0,0);settle(m)
      expect(m.spans(.45).map(s=>[s.lo,s.hi])).toEqual([[0,i+1],[i+1,4]])
    }
  })
  it('finishes in-flight and queued paper continuously before a close or a quick reopen',()=>{
    for(const reopen of [false,true])for(const at of [.14,.32,.48]){
      const m=new LeafMotion(40,2,180)
      m.sync(40,3,180,.85)
      m.tick(at,.85)
      m.sync(40,12,180,.85)
      m.tick(.016,.85)
      m.sync(40,12,0,.85)
      let step=0,concurrent=false
      for(let k=0;k<240;k++){
        const split=m.split
        if(k===6&&reopen)m.sync(40,12,180,.85)
        m.tick(1/120,.85)
        step=Math.max(step,Math.abs(split-m.split))
        if(m.opening<1&&m.turn)concurrent=true
      }
      expect(step).toBeLessThan(.5)
      expect(concurrent).toBe(false)
      expect([m.busy,m.settled,m.opening]).toEqual([false,12,+reopen])
    }
  })
  it('queues navigation even before the first opening frame, preserving a direct open at a saved spread',()=>{
    for(const dt of [0,1e-6,1/60])for(const target of [0,3,9]){
      const m=new LeafMotion(40,0,0)
      m.sync(40,3,180,.85)
      m.stepFrame(dt,.85)
      m.sync(40,5,180,.85)
      m.sync(40,target,180,.85)
      expect([m.settled,m.target,m.split]).toEqual([3,target,4])
      m.tick(.7,.85)
      expect(m.turn).toBeUndefined()
      expect(m.settled).toBe(3)
      m.tick(.14,.85)
      expect(m.opening).toBe(1)
      expect(!!m.turn).toBe(target!==3)
      settle(m)
      expect(m.settled).toBe(target)
    }
  })
  it('waits for full opening, then turns to the latest requested spread',()=>{
    const m=new LeafMotion(40,3,0)
    m.sync(40,3,180,.85)
    m.tick(.25,.85)
    m.sync(40,12,180,.85)
    m.sync(40,7,180,.85)
    m.tick(.25,.85)
    expect([m.settled,m.target,m.turn]).toEqual([3,7,undefined])
    m.tick(.33,.85)
    expect(m.opening).toBe(1)
    expect(m.turn?.p).toBeLessThan(.001)
    settle(m)
    expect(m.settled).toBe(7)
  })
  it('lowers a hovered corner before the front board moves',()=>{
    const m=new LeafMotion(12,2,180)
    m.hint(-1,1,.18);m.tick(.4,.85)
    const lifted=m.spans(0)
    m.sync(12,2,0,.85)
    expect(m.spans(0)).toEqual(lifted)
    m.tick(.04,.85)
    expect(m.opening).toBe(1)
    expect(Math.abs(m.spans(0)[1].lift)).toBeLessThan(.18)
    settle(m)
    expect(m.opening).toBe(0)
  })
  it('preserves the curve when interrupted and snaps on reduced motion or a new binding',()=>{
    const m=new LeafMotion(40,10,0)
    m.sync(40,10,180,.85);m.tick(.42,.85)
    const opened=m.opening
    m.sync(40,10,40,.85)
    expect(m.opening).toBe(opened)
    settle(m);expect(m.opening).toBeCloseTo(40/180,8)
    m.sync(40,10,180,.85,true)
    m.sync(40,20,180,.85);m.tick(.4,.85)
    m.sync(3,2,180,.85)
    expect(m.spans(.45).at(-1)?.hi).toBe(4)
    m.sync(3,0,0,.85,true)
    expect([m.opening,m.busy,m.settled]).toEqual([0,false,0])
  })
  it('does not fling a sheet from a six-pixel tremor near the gutter',()=>{
    for(const dir of [-1,1])for(const width of [280,390,900])for(const u of [0,.05,.2,.4]){
      const m=new LeafMotion(12,3,180)
      m.grab(dir,.75)
      const path=grabPath(defaults,m,u,(x,y,z)=>width/36*x/(1-z/130),gripWidth(width))
      m.scrub(path(-dir*6),4*dir)
      expect(m.release(false,.85)).toBe(3)
    }
  })
  it('keeps short strokes on their original stack at grazing angles in both directions',()=>{
    for(const dir of [-1,1])for(const width of [280,320,390,900])for(const yaw of [0,38,61,78]){
      const m=new LeafMotion(12,3,180)
      const angle=dir*yaw*Math.PI/180
      const project=(x:number,_y:number,z:number)=>
        (x*Math.cos(angle)+z*Math.sin(angle))*width/36
      m.grab(dir,.65)
      const path=grabPath(defaults,m,.85,project,gripWidth(width))
      const from=+(dir<0)
      const travel=(x:number)=>dir*(path(-dir*x)-from)
      const samples=Array.from({length:161},(_,n)=>travel(n/4))
      const steps=samples.slice(1).map((t,i)=>t-samples[i])
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...steps)).toBeLessThanOrEqual(.25/(.26*gripWidth(width))+1e-10)
      expect(travel(16)).toBeGreaterThan(0)
      expect(travel(16)).toBeLessThan(.5)
      m.scrub(path(-dir*16),releaseSpeed(-dir*16,dir*4))
      expect(m.release(false,.85)).toBe(3)
      settle(m)
      expect(m.settled).toBe(3)
    }
  })
  it('eases in flicks by net displacement without accelerating slow gestures',()=>{
    for(const dir of [-1,1]){
      const speed=(dx:number,v:number)=>dir*releaseSpeed(-dir*dx,dir*v)
      expect(speed(16,4)).toBe(0)
      expect(speed(24,4)).toBeCloseTo(2)
      expect(speed(24,.2)).toBeCloseTo(.2)
      expect(speed(32,4)).toBe(4)
      expect(speed(112,-3)).toBe(-3)
      const m=new LeafMotion(12,3,180)
      m.grab(dir,.7)
      m.scrub(dir>0?.32:.68,releaseSpeed(-dir*44,dir*3))
      expect(m.release(false,.85)).toBe(3+dir)
      settle(m)
    }
  })
  it('maps pointer distance monotonically even when the lifted corner turns edge-on',()=>{
    const m=new LeafMotion(12,3,180)
    for(const dir of [-1,1]){
      m.grab(dir,.95)
      const path=grabPath(defaults,m,.89,(x,y,z)=>20*x/(1-z/130),120)
      expect(path(0)).toBeCloseTo(dir===1?0:1)
      const dx=Array.from({length:101},(_,i)=>path(i*16-800))
      expect(dx.slice().sort((a,b)=>b-a)).toEqual(dx)
      expect([dx[0],dx.at(-1)]).toEqual([1,0])
      m.release(true,.85,true)
    }
  })
  it('loads only the first pickup and keeps the bend when braking and catching the back',()=>{
    for(const dir of [1,-1]){
      const m=new LeafMotion(12,3,180)
      m.grab(dir,-.75)
      let calls=0
      const project=(x:number,_y:number,z:number)=>{calls++;return 18*x+dir*14*z}
      const drag=grabPath(defaults,m,.84,project,180)
      const samples=calls
      expect(samples).toBeLessThanOrEqual(164)
      expect(m.turn!.pressure).toEqual({u:.84,load:1})
      for(const dx of [8,16,40,24])m.scrub(drag(-dir*dx),dir*.3)
      expect(calls).toBe(samples)
      m.release(true,.85)
      m.tick(.012,.85)
      const braking=m.spans(0)
      expect(braking.map(s=>s.pressure)).toEqual([undefined,{u:.84,load:1},undefined])
      expect(m.grab(-dir,.55)).toBe(true)
      const caught=grabPath(defaults,m,.59,project,180,{back:dir>0,row:.55})
      expect(calls-samples).toBeLessThanOrEqual(161)
      expect(caught(0)).toBeCloseTo(m.turn!.p,10)
      expect(m.spans(0)).toEqual(braking)
      m.release(true,.85)
      settle(m)
      expect(m.settled).toBe(3)
      m.grab(dir,.8)
      grabPath(defaults,m,.84,(x,_y,z)=>18*x-dir*5*z,180)
      expect(m.turn!.pressure).toBeUndefined()
    }
  })
  it('preloads a frontal pickup and only rolls the near face at a steep angle',()=>{
    for(const dir of [1,-1]){
      const pickup=(ratio:number)=>{
        const m=new LeafMotion(12,3,180)
        m.grab(dir,-.4)
        grabPath(defaults,m,.84,(x,_y,z)=>18*(x+dir*ratio*z),180)
        return m.turn!.pressure
      }
      const flat=pickup(0)!
      expect(flat.load).toBeGreaterThan(0)
      expect(flat.load).toBeLessThan(.25)
      expect(flat.roll).toBeUndefined()
      expect(pickup(-1.5)).toBeUndefined()
      expect(pickup(1)!.roll).toBeCloseTo(.5,9)
      expect(pickup(1.4)).toEqual({u:.84,load:1,roll:1})
      expect(pickup(1.665)!.compression).toBeCloseTo(.5,9)
      expect(pickup(2.08)).toEqual({u:.84,load:1,roll:1,compression:1})
      expect(pickup(2.575)!.edgeOn).toBeCloseTo(.5,9)
      expect(pickup(4.2)!.edgeOn).toBe(1)
    }
  })
  it('bounds the projection work at re-grab and only looks up the path during a drag',()=>{
    for(const dir of [-1,1]){
      const m=new LeafMotion(12,3,180)
      m.grab(dir,.7)
      m.scrub(.37,0)
      let count=0
      const path=grabPath(defaults,m,.82,(x,_y,z)=>{
        count++
        return x*70+z*55
      },180,{row:-.65,back:dir>0})
      const samples=count
      expect(samples).toBeGreaterThan(41)
      expect(samples).toBeLessThanOrEqual(161)
      expect(path(0)).toBeCloseTo(.37,10)
      // Moving and reversing by one pixel must keep the curve continuous.
      const points=Array.from({length:4001},(_,i)=>path(i-2000))
      expect([points[0],points.at(-1)]).toEqual([1,0])
      const steps=points.slice(1).map((p,i)=>points[i]-p)
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...steps)).toBeLessThanOrEqual(1/(.26*180)+1e-10)
      expect(path(0)).toBeCloseTo(.37,10)
      expect(count).toBe(samples)
    }
  })
})
