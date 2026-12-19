import {expect,it} from 'vitest'
import {dragAxis,projectedDrag} from '../src/core/pagePhysics'
import {makeChain,rollPoint,sampleChain} from '../src/core/pageChain'
import {chunkAutoProgress,chunkDuration} from '../src/core/referenceScene'
import {turningChain,boundLayer} from '../src/core/stackGeometry'

it('窄高页面的角卷曲不会拉开装订边第一列网格',()=>{
 const width=.84,height=3.12,chain=makeChain(width,0,0)
 for(const grip of [-1,1]){
  const a=rollPoint(chain,0,grip*.5,height,8,grip)
  const b=rollPoint(chain,1/48,grip*.5,height,8,grip)
  expect(Math.hypot(...b.map((v,i)=>v-a[i]))).toBeCloseTo(width/48,6)
 }
})

it('自动厚块在准备和落地时连续且不倒退',()=>{
 for(const n of [7,12,20]){
  const duration=chunkDuration(n)
  let previous=0,maxStep=0
  for(let i=0;i<=1000;i++){
   const p=chunkAutoProgress(120+duration*i/1000,n)
   expect(p).toBeGreaterThanOrEqual(previous)
   maxStep=Math.max(maxStep,p-previous)
   previous=p
  }
  expect(previous).toBeCloseTo(1,8)
  expect(maxStep).toBeLessThan(.003)
 }
})

it('整页主曲线不折回到装订根部下方',()=>{
 const flat=boundLayer(1,0,0)
 let min=0
 for(const split of [0,.25,.5,.75,1])for(const flex of [.72,1])for(let i=1;i<100;i++){
  const c=turningChain(1,i/100,flex,flat,flat,split)
  for(let j=1;j<=48;j++)min=Math.min(min,sampleChain(c,j/48).z)
 }
 expect(min).toBeGreaterThanOrEqual(-1e-6)
})

it('鼠标和触摸按投影轴计算进度，正交位移不翻页',()=>{
 for(const direction of [1,-1] as const){
  const axis=dragAxis({direction,travelX:-direction*180,travelY:240})
  const drag=(x:number,y:number)=>projectedDrag(x,y,axis.dx,axis.dy,axis.distance)
  expect(drag(-direction*90,120).progress).toBeCloseTo(.5)
  expect(drag(240,direction*180).distance).toBeCloseTo(0)
  expect(drag(direction*90,-120).progress).toBeCloseTo(-.5)
  expect(dragAxis({direction,travelX:0,travelY:0})).toEqual({dx:-direction,dy:0,distance:48})
 }
})
