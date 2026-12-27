import type {BookConfig} from './schema'

export const READ_ANGLE=175
export const leafCount=(c:Pick<BookConfig,'pageCount'|'pageImages'>)=>Math.ceil(Math.max(2,c.pageCount,c.pageImages.length)/2)
export function nextLeaf(index:number,delta:number,count:number){return Math.max(0,Math.min(count,Math.round(index+delta)))}

// Two printed faces per leaf, plus one physical endpaper at either end.
// Studio's short-book stock and binding allowance are preview dimensions in mm.
export const boundLeaves=(pages:number)=>Math.ceil(pages/2)+2
export function bindingThickness(pages:number,board:number){
  return Math.max(8,Math.round((2*board+2.55+boundLeaves(pages)*.16)*100)/100)
}
export function fitBinding(config:BookConfig):BookConfig{
  if(!config.autoThickness)return config
  const thickness=bindingThickness(config.pageCount,config.boardThickness)
  return thickness===config.thickness?config:{...config,thickness}
}

// The reader scales each leaf by the full book thickness as well as by
// stackThicknessPct. Normalize both the leaf count and the space between boards.
export function stackScale(c:BookConfig){
  const coreFraction=(c.thickness-2*c.boardThickness)/c.thickness
  const originalCoreFraction=(27.71-5)/27.71
  return .751394*170/boundLeaves(c.pageCount)*coreFraction/originalCoreFraction
}

// Zero-based even faces appear on the right. Fit, never crop, the artwork.
export function pageArtBox(index:number,width:number,height:number,sourceWidth:number,sourceHeight:number,inside=.115){
  const gutter=width*inside, outer=width*.025, available=width-gutter-outer
  const scale=Math.min(available/sourceWidth,height*.95/sourceHeight)
  const w=sourceWidth*scale,h=sourceHeight*scale
  return {x:(index%2?outer:gutter)+(available-w)/2,y:(height-h)/2,w,h}
}
