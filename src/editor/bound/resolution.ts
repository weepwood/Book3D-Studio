import type {Vector2,WebGLRenderer} from 'three'

// A very slow first draw can be followed by a burst of nearly identical
// frames queued ahead of the user's next input. Space out only the first
// two automatic poses. The middle of a turn needs every available frame.
const recoveryFrames=7
const spacingMs=32
export class MotionResolution {
  private pressure=0
  private scale=1
  private applied?:number
  private native=1
  private last=0
  private recovery=0
  private next=0
  private deferredAt=0

  constructor(private size:Vector2){}

  get constrained(){return this.scale<1}

  firstDraw(milliseconds:number){
    if(milliseconds>=500)this.recovery=recoveryFrames
  }

  defer(now:number){
    if(!this.recovery||this.scale!==1||now>=this.next)return false
    this.deferredAt=now
    return true
  }

  original(gl:WebGLRenderer){
    const current=gl.getPixelRatio()
    // A resize or a move between displays can replace our temporary DPR.
    if(current!==this.applied)this.native=current
    return this.native
  }

  apply(gl:WebGLRenderer,now:number,seconds:number,moving:boolean){
    const native=this.original(gl)
    // The motion clock includes skipped callbacks. Only the last
    // scheduling interval is evidence of a slow renderer.
    if(this.deferredAt)seconds=Math.min(seconds,Math.max(0,now-this.deferredAt)*.001)
    this.deferredAt=0
    if(now-this.last>5000)this.pressure=0
    if(!moving)this.scale=1
    else{
      this.last=now
      // Leave the first pose at native size. A synchronous buffer
      // resize here can delay the next button or pointer event.
      const recovering=this.recovery>0
      if(seconds>.04)this.pressure=Math.min(4,this.pressure+(seconds>=.075?2:1))
      else if(seconds>0&&seconds<.028)this.pressure=Math.max(0,this.pressure-.25)
      if(seconds>=.18&&this.pressure>=4)this.recovery=recoveryFrames
      else if(this.recovery&&seconds>0&&seconds<.04)this.recovery--
      if(this.next&&this.scale===1&&(recovering||this.pressure>=4)){
        this.scale=(recovering||seconds>=.075)?.64:.78
      }
    }
    this.next=moving?now+spacingMs:0
    const ratio=native*this.scale
    if(gl.getPixelRatio()!==ratio){
      const {x,y}=gl.getSize(this.size)
      gl.setDrawingBufferSize(x,y,ratio)
    }
    this.applied=ratio
  }
}
