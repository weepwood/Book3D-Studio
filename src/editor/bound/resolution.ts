import type {Vector2,WebGLRenderer} from 'three'

// React to sustained scheduling pressure, not the GPU brand or the speed
// of a single shader compilation. Change scale at most once in a turn.
// A held page is an inspection pose, so it also gets the full buffer.
export class MotionResolution {
  private pressure=0
  private scale=1
  private applied?:number
  private native=1
  private last=0

  constructor(private size:Vector2){}

  get constrained(){return this.scale<1}

  original(gl:WebGLRenderer){
    const current=gl.getPixelRatio()
    // A resize or a move between displays can replace our temporary DPR.
    if(current!==this.applied)this.native=current
    return this.native
  }

  apply(gl:WebGLRenderer,now:number,seconds:number,moving:boolean){
    const native=this.original(gl)
    if(now-this.last>5000)this.pressure=0
    if(!moving)this.scale=1
    else{
      this.last=now
      if(seconds>.04)this.pressure=Math.min(4,this.pressure+(seconds>=.075?2:1))
      else if(seconds>0&&seconds<.028)this.pressure=Math.max(0,this.pressure-.25)
      if(this.scale===1&&this.pressure>=4){
        this.scale=seconds>=.075?.64:.78
      }
    }
    const ratio=native*this.scale
    if(gl.getPixelRatio()!==ratio){
      const {x,y}=gl.getSize(this.size)
      gl.setDrawingBufferSize(x,y,ratio)
    }
    this.applied=ratio
  }
}
