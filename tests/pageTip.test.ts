import {expect,it} from 'vitest'
import {newTurn} from '../src/core/pagePhysics'
import {dragTipAngle} from '../src/core/pageTip'
import {boundLayer,turningChain} from '../src/core/stackGeometry'

it('拖动纸尖左右镜像，松手后在落地前回正',()=>{
 for(const d of [1,-1] as const){
   const turn=newTurn(d)
   turn.dragTarget=.61
   turn.renderProgress=.55
   const angle=dragTipAngle(turn,true,1,1/60)
   expect(angle*d).toBeGreaterThan(0)
   expect(dragTipAngle(turn,false,1,1/60)).toBeCloseTo(angle)
   turn.renderProgress=.76
   expect(dragTipAngle(turn,false,1,1/60)).toBe(0)
   expect(turn.tip).toBeUndefined()
 }
})
it('纸尖弯曲仅作用于外半页，纸根保持相同的切线与位置',()=>{
 const flat=boundLayer(1,0,0)
 const a=turningChain(1,.5,1,flat,flat,.5,0)
 const b=turningChain(1,.5,1,flat,flat,.5,.5)
 expect(b.positions.slice(0,34)).toEqual(a.positions.slice(0,34))
 expect(b.tangents.slice(0,34)).toEqual(a.tangents.slice(0,34))
 expect(b.positions[64]).toBeLessThan(a.positions[64])
})
