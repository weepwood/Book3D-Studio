import {chromium} from '@playwright/test'

// All three local probes use an isolated browser and the same GPU opt-in.
export const url=new URL(process.env.STUDIO_URL||'http://127.0.0.1:4173/')
if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)){
  throw Error('仅支持本地预览')
}
export function openBrowser(){
  return chromium.launch({
    executablePath:process.env.BOOK3D_CHROMIUM_EXECUTABLE||undefined,
    args:process.env.BOOK3D_HARDWARE_GPU==='1'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
  })
}
