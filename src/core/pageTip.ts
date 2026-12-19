import {clamp,type TurnState} from './pagePhysics'
import {PRESS_STACK_PROFILE as profile} from './stackProfile'
// Work in right-to-left angles even when the pointer is turning back.
// Capture the bend on release and unwind it as the sheet leaves the apex.
export function dragTipAngle(turn:TurnState,dragging:boolean,goal:number,dt:number){
 const phase=(p:number)=>turn.direction===1?p:1-p
 const p=phase(turn.renderProgress)
 const smooth=(x:number)=>clamp(x)**2*(3-2*clamp(x))
 if(dragging){
   const weight=1-smooth(Math.abs(p-.5)/profile.tipFlopBand)
   const target=weight*Math.tanh((phase(turn.dragTarget)-.5)*6*Math.PI)
   const prev=turn.tip?.angle??0
   turn.tip={angle:prev+(target-prev)*(1-Math.pow(.82,60*dt))}
 }
 const tip=turn.tip
 if(!tip)return 0
 let bend=tip.angle
 if(!dragging){
   const release=tip.release??={start:p,elapsed:0,goal:phase(goal)}
   release.elapsed+=dt
   const exit=release.goal===1 ? .75 : .25
   const distance=exit-release.start
   const byTime=distance*(release.goal===1?1:-1)<=.001
   const t=byTime?release.elapsed/.14:(p-release.start)/distance
   bend*=1-smooth(t)
   if(t>=1||Math.abs(bend)<.002){turn.tip=undefined;return 0}
 }
 return bend*profile.tipFlopRad*smooth((Math.min(p,1-p)-.08)/.22)
}
