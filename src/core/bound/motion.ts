import {clamp01, liftedProgress, smooth, type Pressure, type Span} from './section'
import {boundLeaves,READ_ANGLE} from '../binding'

type Travel={start:number,end:number,elapsed:number,delay:number,seconds:number,speed:number}
type Turn={lo:number,hi:number,p:number,velocity:number,grip:number,drag:number,held:boolean,pressure?:Pressure,travel?:Travel}
const closePacketSeconds=.26

function travel(start:number,end:number,seconds:number,speed=0):Travel{
  // Bound the Hermite tangent so a reversal can brake without pushing a
  // packet through the neighbouring stack.
  const clearance=speed>0?1-start:start
  const bounded=Math.sign(speed)*Math.min(Math.abs(speed),3*clearance/seconds)
  return {start,end,elapsed:0,delay:0,seconds,speed:bounded}
}
function value(t:Travel){
  const u=clamp01(t.elapsed/t.seconds)
  return t.start+(t.end-t.start)*smooth(u)+t.speed*t.seconds*u*(1-u)**2
}
function speed(t:Travel){
  const u=clamp01(t.elapsed/t.seconds)
  return (t.end-t.start)*6*u*(1-u)/t.seconds+t.speed*(1-u)*(1-3*u)
}

export function spreadAmount(opening:number){return opening>=READ_ANGLE?1:clamp01(opening/180)}

// The integer cursor counts *printed* leaves. Material ranges include a
// flyleaf at either end. Only one contiguous packet can leave the stacks at
// a time. Pending input changes its destination, never the material in flight.
export class LeafMotion {
  settled:number
  target:number
  leaves:number
  opening:number
  private lid?:Travel
  turn?:Turn
  private hover=0
  private hoverGoal=0
  private lowering?:{lift:number,elapsed:number}
  private grip=-.65
  private nextGrip=-.65
  private fast=false
  constructor(count:number,index:number,opening:number){
    this.leaves=boundLeaves(count)
    this.target=this.settled=index
    this.opening=spreadAmount(opening)
  }
  get travelling(){return !!(this.lid||this.turn&&!this.turn.held)}
  get paused(){return !!(this.turn?.held&&this.turn.travel)}
  get busy(){return !this.paused&&(this.travelling||this.hover!==this.hoverGoal)}
  get split(){
    const t=this.turn
    return 1+(t?t.lo+(t.hi-t.lo)*t.p:this.settled)
  }
  private begin(duration:number,grip:number){
    if(this.target===this.settled||this.turn)return
    const lo=Math.min(this.target,this.settled),hi=Math.max(this.target,this.settled)
    const p=+(this.settled===hi)
    this.turn={lo,hi,p,velocity:0,grip,drag:p?-1:1,held:false,travel:travel(p,1-p,duration)}
    // A lifted corner belongs to exactly one physical sheet. Lower it
    // before a jump or an opposite turn instead of applying its signed
    // displacement to the other stack.
    if(this.hover&&(this.hover*this.turn.drag<0||hi-lo>1)){
      this.lowering={lift:this.hover,elapsed:0}
    }
    this.hoverGoal=0
  }
  private aim(end:number,duration:number){
    const t=this.turn!
    t.held=false
    this.hoverGoal=0
    const time=duration*Math.max(.2,Math.sqrt(Math.abs(end-t.p)))
    t.travel=travel(t.p,end,time,t.velocity)
  }
  sync(count:number,index:number,opening:number,duration:number,reduce=false){
    const leaves=boundLeaves(count),amount=spreadAmount(opening)
    if(leaves!==this.leaves||reduce){
      this.leaves=leaves
      this.settled=this.target=index
      this.turn=undefined
      this.lowering=undefined
      this.fast=false
      this.hover=this.hoverGoal=0
      if(reduce){this.lid=undefined;this.opening=amount;return}
    }
    const redirect=(this.lid?.end??this.opening)!==amount
    if(redirect){
      const seconds=.82*Math.max(.22,Math.sqrt(Math.abs(amount-this.opening)))
      this.lid=this.opening===amount?undefined:travel(this.opening,amount,seconds,this.lid?speed(this.lid):0)
      this.hoverGoal=0
      if(this.hover&&!this.turn&&amount<1)this.lowering={lift:this.hover,elapsed:0}
    }
    if(this.opening<1){
      // Remember input during the cover sweep. Changing the split here
      // would instantly transfer a group of sheets between the boards.
      this.target=index
      // A saved spread can be selected as we start to open a closed
      // book. Later requests must queue even before the first frame.
      if(!this.lid||(!this.opening&&redirect))this.settled=index
      return
    }
    if(index===this.target&&(!redirect||!this.turn))return
    this.target=index
    if(!this.turn){
      this.begin(amount===1?duration:closePacketSeconds,this.nextGrip)
    }else{
      const t=this.turn
      this.fast=true
      const end=+(index>=(t.hi+t.lo)*.5)
      this.aim(end,amount===1?duration*.58:closePacketSeconds)
    }
    this.nextGrip=-.65
  }
  moveCover(amount:number){
    if(this.turn)return
    this.lid=undefined
    this.opening=clamp01(amount)
  }
  hint(side:number,grip:number,amount:number){
    if(this.turn||this.opening!==1||this.lid)return
    if(side && (side>0?this.settled<this.leaves-2:this.settled>0)){
      if(!this.hover||side*this.hover>0)this.grip=grip
      this.nextGrip=grip
      this.hoverGoal=side*amount
    }else this.hoverGoal=0
  }
  // Holding an already lifted corner should not let it settle under
  // the pointer. A tap, cancel or release resumes automatic movement.
  holdCorner(side:number,grip:number){
    if(this.turn||this.opening!==1||this.lid)return
    this.nextGrip=grip
    this.hoverGoal=this.hover*side>0?this.hover:0
  }
  // Fade the preload with distance, so stopping the pointer also stops
  // the shape, and dragging back can recover the lifted starting pose.
  turnLift(progress:number){
    if(!this.hover||!this.turn)return 0
    const distance=this.turn.drag===1?progress:1-progress
    return this.hover*(1-smooth(distance/.32))
  }
  // Pressing the moving sheet freezes its exact curve and queued target.
  // Only a real drag replaces that curve with a manually scrubbed one.
  pause(){
    if(!this.turn?.travel||this.lid||this.lowering)return false
    this.turn.travel.delay=0
    this.turn.held=true
    return true
  }
  resume(){
    if(this.turn?.travel)this.turn.held=false
  }
  grab(direction:number,grip:number){
    if(this.opening!==1||this.lid)return false
    if(!this.turn){
      const other=this.settled+direction
      if(other<0||other>this.leaves-2)return false
      if(this.hover*direction>0)grip=this.grip
      const p=+(direction<0)
      this.turn={lo:Math.min(this.settled,other),hi:Math.max(this.settled,other),p,velocity:0,grip,drag:direction,held:true}
    }else{
      this.turn.held=true
      this.turn.travel=undefined
    }
    if(this.lowering||this.turn.drag*this.hover<0)this.hover=0
    this.lowering=undefined
    this.hoverGoal=this.hover
    this.fast=false
    return true
  }
  scrub(p:number,velocity:number){
    if(!this.turn?.held)return
    this.turn.p=clamp01(p)
    this.turn.velocity=velocity
  }
  release(cancel:boolean,duration:number,reduced=false){
    const t=this.turn
    if(t?.held){
      const end=cancel?+(this.settled===t.hi):+(t.p+Math.max(-.24,Math.min(.24,t.velocity*.105))>=.5)
      this.target=end?t.hi:t.lo
      if(reduced){
        this.hover=this.hoverGoal=0
        this.settled=this.target
        this.turn=undefined
      }else this.aim(end,duration*.8)
    }
    return this.target
  }
  // A stalled event loop should not carry a fast turn from the table to
  // the other side in one frame. Keep normal cadence at 30 Hz and above,
  // with at least six steps for longer, uninterrupted automatic turns.
  stepFrame(elapsed:number,duration:number,congested=false){
    const curve=this.turn?.travel??this.lid
    const seconds=curve?.seconds??duration
    // After sustained stalls allow the motion to catch up. Keep a tighter
    // bound on braking curves and on the first isolated long frame.
    const cap=congested&&!curve?.speed?1/6:1/12
    let limit=Math.min(cap,Math.max(1/30,seconds/6))
    if(this.lid&&!this.turn&&this.lid.end===1&&this.target!==this.settled){
      // tick carries the end of the cover sweep into the queued page.
      // That page may have a much shorter duration than the cover.
      limit=Math.min(limit,this.lid.seconds-this.lid.elapsed+duration/6)
    }
    let step=Math.min(elapsed,limit)
    if(curve){
      // A slow renderer can alternate a long stall with a burst of short
      // intervals. Retain at most a quarter turn of lost time on this
      // curve alone. Only recover it at reduced resolution. At full
      // speed near the midpoint, add at most 15% to a short interval.
      if(!elapsed||curve.speed||!this.travelling||this.lowering)curve.delay=0
      else{
        const phase=curve.elapsed/seconds
        const gain=.15+.75*(2*phase-1)**2
        const remaining=Math.max(0,seconds-curve.elapsed-step)
        const extra=congested?Math.min(curve.delay,elapsed*gain,limit-step,remaining):0
        curve.delay=Math.min(.25*seconds,curve.delay-extra+(elapsed-step))
        step+=extra
      }
    }
    this.tick(step,duration)
  }
  tick(dt:number,duration:number){
    if(this.paused)return
    // Complete the packet already in flight before closing. Otherwise
    // two unrelated mesh layouts (page turn and cover lag) can exchange
    // places in mid-air. A reopen can still retarget either movement.
    if(this.lid&&!this.turn&&!this.lowering){
      const t=this.lid
      t.elapsed+=dt
      this.opening=value(t)
      if(t.elapsed>=t.seconds){
        this.opening=t.end
        this.lid=undefined
        if(this.opening===1){
          this.begin(duration,this.nextGrip)
          this.nextGrip=-.65
          dt=t.elapsed-t.seconds
        }else this.settled=this.target
      }
    }
    const t=this.turn
    if(this.lowering){
      const duration=.065
      this.lowering.elapsed+=dt
      this.hover=this.lowering.lift*(1-smooth(this.lowering.elapsed/duration))
      if(this.lowering.elapsed<duration)return
      dt=this.lowering.elapsed-duration
      this.lowering=undefined
    }
    if(t?.travel&&!t.held){
      const curve=t.travel
      curve.elapsed+=dt
      t.p=value(curve)
      t.velocity=speed(curve)
      if(curve.elapsed>=curve.seconds){
        this.settled=curve.end?t.hi:t.lo
        this.turn=undefined
        this.hover=this.hoverGoal=0
        this.begin(this.lid?closePacketSeconds:duration*(this.fast?.62:1),this.nextGrip)
        this.fast=false
      }
    }
    if(this.hover!==this.hoverGoal){
      this.hover+=(this.hoverGoal-this.hover)*(1-Math.exp(-dt*24))
      if(Math.abs(this.hover-this.hoverGoal)<.0005)this.hover=this.hoverGoal
      if(this.hover*this.hoverGoal>0)this.grip=this.nextGrip
    }
  }
  spans(coupling:number):Span[]{
    const list:Span[]=[]
    function append(lo:number,hi:number,progress:number,drag=0,grip=0,lift=0){
      if(hi<=lo)return
      progress=liftedProgress(progress,lift)
      // Adjacent sheets at either stop form one volume. Do not leave two
      // coincident internal faces on the first/last frame of a turn.
      const prev=list.at(-1)
      if(prev&&prev.progress===progress&&(progress===0||progress===1)&&!lift&&!prev.lift){
        prev.hi=hi
        prev.grip=prev.drag=0
        prev.pressure=undefined
      }else list.push({lo,hi,progress,drag,grip,lift,pressure:drag?t?.pressure:undefined})
    }
    const n=this.leaves,k=this.settled+1
    const t=this.turn
    if(!this.opening)append(0,n,0)
    else if(t&&!this.lowering){
      append(0,t.lo+1,1)
      append(t.lo+1,t.hi+1,t.p,t.drag,t.grip,this.turnLift(t.p))
      append(t.hi+1,n,0)
    }else if(this.hover){
      const i=this.hover>0?k:k-1
      append(0,i,1)
      append(i,i+1,+(this.hover<0),0,this.grip,this.hover)
      append(i+1,n,0)
    }else{
      const lag=(1-coupling)*.25*Math.sin(this.opening*Math.PI)
      if(lag>.0001&&k>1){
        append(0,1,1)
        append(1,k,1-lag)
      }else append(0,k,1)
      append(k,n,0)
    }
    return list
  }
}
