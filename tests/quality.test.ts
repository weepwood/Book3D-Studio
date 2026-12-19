import {describe,it,expect} from 'vitest'
import {isSoftwareRenderer,qualityProfile} from '../src/core/quality'
describe('渲染画质档位',()=>{
 it('软件光栅器识别为轻量档，硬件 GPU 保留完整效果',()=>{
  expect(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)')).toBe(true)
  expect(isSoftwareRenderer('Mesa/X.org, llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true)
  expect(isSoftwareRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)')).toBe(false)
  expect(isSoftwareRenderer('ANGLE (Intel, Intel(R) Iris(TM) Plus Graphics 640, OpenGL 4.1)')).toBe(false)
  const lite=qualityProfile('SwiftShader',null,false)
  expect(lite.lite).toBe(true);expect(lite.level).toBe('lite')
  expect(lite.maxPixelRatio).toBe(1);expect(lite.shadowMapSize).toBe(0)
  expect(lite.environment).toBe(false);expect(lite.paperGrain).toBe(false)
  expect(lite.pageSegmentsU).toBeLessThan(48);expect(lite.pageTextureWidth).toBeLessThan(960)
  const full=qualityProfile('ANGLE Metal Apple M4',null,false)
  expect(full.lite).toBe(false);expect(full.maxPixelRatio).toBe(2);expect(full.shadowMapSize).toBe(2048)
  expect(full.environment).toBe(true);expect(full.paperGrain).toBe(true)
  expect(qualityProfile('ANGLE Metal Apple M4',null,true).shadowMapSize).toBe(512)
 })
 it('URL 覆盖只影响档位选择，不改变渲染器检测结果',()=>{
  expect(qualityProfile('SwiftShader','full',false).lite).toBe(false)
  expect(qualityProfile('ANGLE Metal','lite',false).lite).toBe(true)
  const forced=qualityProfile('SwiftShader','full',false)
  expect(forced.software).toBe(true);expect(forced.shadowMapSize).toBe(2048)
 })
})
