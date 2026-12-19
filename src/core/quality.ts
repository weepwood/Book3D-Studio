// Runtime quality selection. Software rasterizers (SwiftShader, llvmpipe,
// Basic Render Driver) pay for every fragment on the CPU, so they use a
// lighter profile: no MSAA, 1x pixel ratio, no environment IBL, no real-time
// shadow map (a baked soft contact shadow replaces it), and slightly coarser
// page tessellation. Hardware GPUs keep the full visual profile.
// `?quality=lite|full` overrides the automatic decision for diagnostics.
export type QualityLevel='lite'|'full'
export type QualityProfile={
  level:QualityLevel
  lite:boolean
  renderer:string
  software:boolean
  pageSegmentsU:number
  pageSegmentsV:number
  pageTextureWidth:number
  maxPixelRatio:number
  shadowMapSize:number
  paperGrain:boolean
  environment:boolean
}
const SOFTWARE=/swiftshader|llvmpipe|softpipe|software|basic render|swangle/i
export function isSoftwareRenderer(name:string){return SOFTWARE.test(name)}
export function qualityProfile(renderer:string,override:string|null,mobileViewport:boolean):QualityProfile{
  const software=isSoftwareRenderer(renderer)
  const lite=override==='lite'||(override!=='full'&&software)
  return {
    level:lite?'lite':'full',lite,renderer,software,
    pageSegmentsU:lite?32:48,pageSegmentsV:lite?12:18,
    pageTextureWidth:lite?640:960,
    maxPixelRatio:lite?1:2,
    shadowMapSize:lite?0:mobileViewport?512:2048,
    paperGrain:!lite,
    environment:!lite,
  }
}
export function probeRenderer(){
  try{
    const canvas=document.createElement('canvas')
    const gl=(canvas.getContext('webgl2')??canvas.getContext('webgl')) as WebGLRenderingContext|null
    if(!gl)return {renderer:'',software:false}
    const debug=gl.getExtension('WEBGL_debug_renderer_info')
    const renderer=String(debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)??'')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return {renderer,software:isSoftwareRenderer(renderer)}
  }catch{return {renderer:'',software:false}}
}
export function resolveQuality(override:string|null,mobileViewport:boolean):QualityProfile{
  return qualityProfile(probeRenderer().renderer,override,mobileViewport)
}
