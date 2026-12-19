import {PRESS_SCENE as R} from './referenceScene'
import {clamp} from './pagePhysics'
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t))

// Nomad Letters: the cover starts after the book has travelled towards
// centre. Closing retracts the boards first, then returns the whole volume.
export function presentationTime(opening:boolean,elapsed:number){
 const delay=R.openDelayMs,closeBoard=R.closeMs-R.openDelayMs*2
 return opening
   ?{cover:smooth((elapsed-delay)/R.coverMs),travel:smooth(elapsed/delay),done:elapsed>=delay+R.coverMs}
   :{cover:1-smooth(elapsed/closeBoard),travel:1-smooth((elapsed-closeBoard)/(R.closeMs-closeBoard)),done:elapsed>=R.closeMs}
}

export function presentationPose(angle:number,travel:number,mobile:boolean){
 const spread=smooth(angle/180)
 const facing=smooth((angle-12)/152)
 const closed=1-facing
 const arrival=clamp(travel)*closed
 // The editor's initial yaw is -28 degrees. Orbit round the spine side
 // before settling on the centre line of the double-page spread.
 return {
   azimuth:(-51*closed+13*arrival)*Math.PI/180,
   roll:(13*closed+2*arrival)*Math.PI/180,
   elevation:(2.29-10*closed-4*arrival)*Math.PI/180,
   approach:closed+.06*arrival,
   x:spread*.5-.065*(1-travel)*closed,
   y:.028*arrival,
   pitchCorrection:mobile?9.5*spread:0,
 }
}
