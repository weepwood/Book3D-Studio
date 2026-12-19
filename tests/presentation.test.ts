import {expect,it} from 'vitest'
import {MeshPhysicalMaterial,Texture} from 'three'
import {restingLayer,bindingCompression,bindingHeight,turningChain,createStackGeometry} from '../src/core/stackGeometry'
import {sampleChain} from '../src/core/pageChain'
import {presentationPose,presentationTime} from '../src/core/presentation'
import {applyFinish,stockMap} from '../src/core/coverFinish'
import {defaults} from '../src/core/schema'

it('开书先移镜再开盖，合书先收盖再退回，首尾对称',()=>{
 for(const opening of [true,false]){
   let before=opening?0:1
   for(let i=0;i<=2000;i+=10){
     const p=presentationTime(opening,i)
     expect((p.cover+p.travel-2*before)*(opening?1:-1)).toBeGreaterThanOrEqual(-1e-9)
     before=(p.cover+p.travel)/2
     if(p.cover>0)expect(p.travel).toBe(1)
   }
   expect(before).toBe(opening?1:0)
 }
 const end=presentationPose(180,1,false)
 expect(end.x).toBe(.5)
 expect(Math.abs(end.azimuth)+Math.abs(end.roll)).toBe(0)
 expect(presentationPose(180,1,true).pitchCorrection).toBe(9.5)
})

it('有弧度的书芯外缘守恒，内外层不逆序，外露长度覆盖极端规格',()=>{
 for(const w of [.82,1.47,2.48])for(const d of [.02,.27,.784])for(const coupling of [0,.45,1]){
   const c=bindingCompression(1,coupling,w,d)
   const heights=new Float64Array(49)
   for(let layer=0;layer<=8;layer++){
     const depth=d*layer/8
     const curve=restingLayer(w,depth,c)
     expect(curve.width).toBeGreaterThanOrEqual(.96*w-1e-9)
     const root=bindingHeight(depth,c)
     expect(sampleChain(curve,1).z+root).toBeCloseTo(depth,4)
     let length=0
     for(let i=0;i<=48;i++){
       const point=sampleChain(curve,i/48)
       expect(root+point.z).toBeGreaterThanOrEqual(heights[i]-1e-6)
       heights[i]=root+point.z
       if(i){const previous=sampleChain(curve,(i-1)/48);length+=Math.hypot(point.x-previous.x,point.z-previous.z)}
     }
     expect(length/curve.width).toBeCloseTo(1,3)
   }
 }
})

it('中间跨页呈拱形，落地两端和左右书芯共用实际宽度',()=>{
 const w=1.47,r=restingLayer(w,.135,.71),l=restingLayer(w,.045,.71,-1)
 expect(sampleChain(r,.5).z).toBeGreaterThan(sampleChain(r,1).z+.01)
 expect(r.width).toBeLessThan(l.width)
 expect(turningChain(w,0,.72,r,l)).toBe(r)
 const end=turningChain(w,1,.72,r,l)
 expect(end.width).toBe(l.width)
 expect(sampleChain(end,1).x).toBeCloseTo(-sampleChain(l,1).x,8)
 const block=createStackGeometry(w,2,4)
 block.pose([restingLayer(w,0,.71),r],.135,1,.71)
 const attr=block.g.getAttribute('edgeDistance')
 expect(attr.itemSize).toBe(4)
 expect(Math.max(...Array.from({length:attr.count},(_,i)=>attr.getX(i)))).toBeCloseTo(.135*15.6/w)
 block.g.dispose()
})

it('封面材质切换释放金属遮罩，书脊纹理按物理尺寸缩放',()=>{
 const m=new MeshPhysicalMaterial(),art=new Texture()
 const cloth=stockMap(defaults,defaults.width),spine=stockMap(defaults,defaults.thickness)
 expect(cloth.repeat.x/spine.repeat.x).toBeCloseTo(defaults.width/defaults.thickness)
 applyFinish(m,defaults,cloth,art)
 expect(m.metalnessMap).toBe(art)
 expect(m.sheen).toBeGreaterThan(0)
 applyFinish(m,{...defaults,finish:'gloss'},cloth,null)
 expect(m.metalnessMap).toBeNull()
 expect(m.metalness).toBe(0)
 expect(m.clearcoat).toBeGreaterThan(0)
 applyFinish(m,{...defaults,finish:'matte'},cloth,null)
 expect(m.clearcoat).toBe(0)
 expect(m.sheen).toBe(0)
 m.dispose();art.dispose();cloth.dispose();spine.dispose()
})
