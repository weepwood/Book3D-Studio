import * as T from 'three'
import type {BookConfig} from './schema'

// A small periodic height field in physical units. Alternating thread height
// gives the cloth a warp and weft under moving light, including custom covers.
export function stockHeight(finish:BookConfig['finish'],x:number,y:number){
 const warp=Math.cos(x*Math.PI/4),weft=Math.cos(y*Math.PI/4)
 const over=.5+.5*Math.cos(x*Math.PI/8)*Math.cos(y*Math.PI/8)
 const noise=Math.sin((x+31)*127.1+(y+7)*311.7)*43758.5453
 const fibre=noise-Math.floor(noise)-.5
 return finish==='cloth' ? .5+.33*(over*warp+(1-over)*weft)+.18*fibre:.5+.32*fibre
}

export function stockMap(c:BookConfig,width:number){
 const size=128,data=new Uint8Array(size*size)
 for(let i=0;i<data.length;i++)data[i]=Math.round(255*stockHeight(c.finish,i%size,Math.floor(i/size)))
 const map=new T.DataTexture(data,size,size,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.anisotropy=4
 const tile=c.finish==='cloth'?12:20
 map.repeat.set(width/tile,c.height/tile);map.needsUpdate=true
 return map
}

export function applyFinish(mat:T.MeshPhysicalMaterial,c:BookConfig,stock:T.Texture,ink:T.Texture|null){
 mat.bumpMap=stock
 mat.bumpScale=c.finish==='cloth' ? .027 : c.finish==='matte' ? .004 : .001
 mat.roughness=c.roughness
 mat.sheen=c.finish==='cloth' ? .22 : 0
 mat.sheenColor.set(c.coverColor).lerp(new T.Color(1,1,1),.32)
 mat.sheenRoughness=.76
 mat.clearcoat=c.finish==='gloss' ? .85 : 0
 mat.clearcoatRoughness=.18
 // The native artwork can supply separate plate coverage. Never infer
 // metallic areas from the brightness of an imported photograph.
 mat.metalnessMap=mat.roughnessMap=ink
 mat.metalness=ink ? .62 : 0
 mat.needsUpdate=true
}
