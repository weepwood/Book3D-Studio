import * as T from 'three'
import {PRESS_SCENE as R} from './referenceScene'
// Match the pinned Three r174 directional shadow call only. The unrolled
// loop indices remain intact; two deterministic texel-offset PCF samples.
export function paperShadowChunk(source:string){
 const call='getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )'
 const sample=(sign:number)=>call.replace('vDirectionalShadowCoord[ i ] )', 'vDirectionalShadowCoord[ i ] + vec4( vec2( '+(sign*.45).toFixed(2)+', '+(sign*.25).toFixed(2)+' ) / directionalLightShadow.shadowMapSize * vDirectionalShadowCoord[ i ].w, 0.0, 0.0 ) )')
 return source.replace(call,'( 0.5 * '+sample(1)+' + 0.5 * '+sample(-1)+' )')
}
// Limit additive RGB grain on very dark inks/endpapers. Keep the observed
// source amplitude on lit paper; this luminance cap is an editor adaptation.
export function paperGrainAmplitude(lum:number,strength:number=R.paper.shadowGrain){const t=T.MathUtils.smoothstep(lum,.3,1.2);return Math.min((.3+.7*(1-t))*strength*.75,Math.max(0,lum)*.45)}
export function applyPaperShading(mat:T.MeshPhongMaterial,flip=false,grainScale=1){
 const p=R.paper,side=flip?1:0
 mat.customProgramCacheKey=()=> 'book3d-paper-gutter-v4'
 mat.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,{paperFlip:{value:side},paperBounce:{value:new T.Color(...p.bounceColor)},paperGrain:{value:p.shadowGrain*grainScale},paperEdge:{value:new T.Vector3(p.edgeBand,p.edgeBright,p.edgeDark)}})
   shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 paperUV;').replace('#include <uv_vertex>','#include <uv_vertex>\npaperUV=uv;')
   shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 paperUV; uniform float paperFlip; uniform vec3 paperBounce; uniform float paperGrain; uniform vec3 paperEdge;')
     .replace('#include <lights_fragment_begin>',paperShadowChunk(T.ShaderChunk.lights_fragment_begin))
     .replace('#include <opaque_fragment>',`
       float spineU=clamp(mix(paperUV.x,1.0-paperUV.x,paperFlip),0.0,1.0);
       float tilt=pow(clamp(1.0-abs(dot(normalize(normal),normalize(vViewPosition))),0.0,1.0),1.5);
       float bounce=pow(1.0-smoothstep(0.0,.29,spineU),1.87)*(.8+.6*tilt);
       // Reflected light falls off before the deep binding crease.
       outgoingLight+=paperBounce*bounce*.39*.6*smoothstep(.0,.11,spineU);
       float band=1.0-smoothstep(0.0,.14,spineU);
       float core=1.0-smoothstep(0.0,.045,spineU);
       float crease=min(.68,.28*band*band*(.75+.25*tilt)+.38*core*core);
       vec3 hue=vec3(0.0);
       #if NUM_DIR_LIGHTS > 0
       for(int j=0;j<NUM_DIR_LIGHTS;j++){hue+=directionalLights[j].color;}
       #endif
       float hueLum=dot(hue,vec3(.2126,.7152,.0722));
       hue=hueLum>1e-4?hue/hueLum:vec3(1.0);
       outgoingLight*=(1.0-crease)*mix(vec3(1.0),hue,clamp(crease*3.3,0.0,.6));
       // Surface tangents from the UV Jacobian, rather than screen-axis
       // derivatives. The independent cover basis may mirror the left page.
       vec2 du=dFdx(paperUV),dv=dFdy(paperUV);
       vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
       float det=du.x*dv.y-du.y*dv.x;
       if(abs(det)>1e-9){
         vec3 U=(dx*dv.y-dy*du.y)*sign(det)*(1.0-2.0*paperFlip);
         vec3 V=(dy*du.x-dx*dv.x)*sign(det);
         vec3 view=normalize(vViewPosition);
         float fore=smoothstep(1.0-paperEdge.x,1.0,spineU)*max(0.0,dot(view,normalize(U)));
         float head=smoothstep(1.0-paperEdge.x,1.0,paperUV.y)*max(0.0,dot(view,normalize(V)));
         float tail=(1.0-smoothstep(0.0,paperEdge.x,paperUV.y))*max(0.0,dot(view,-normalize(V)));
         float edge=max(fore,max(head,tail));
         outgoingLight*=mix(1.0,mix(paperEdge.y,paperEdge.z,abs(dot(normalize(normal),view))),edge);
       }
       // Independent stable screen-space grain (no perpetual animation).
       // Software rasterizers compile without grain so the three sin() hashes
       // are skipped per pixel; the paper lighting and edge shading remain.
       if(paperGrain>0.0){
         vec2 pxy=gl_FragCoord.xy;
         vec3 noise=vec3(fract(sin(dot(pxy,vec2(17.31,87.19)))*23453.123),fract(sin(dot(pxy,vec2(43.73,19.81)))*34732.321),fract(sin(dot(pxy,vec2(79.39,53.11)))*19721.213))-.5;
         float lum=dot(outgoingLight,vec3(.2126,.7152,.0722));
         float amplitude=min((.3+.7*(1.0-smoothstep(.3,1.2,lum)))*paperGrain*.75,max(0.0,lum)*.45);
         // Paper fibre is mostly luminance variation, not RGB speckle.
         float fibre=dot(noise,vec3(.2126,.7152,.0722));
         outgoingLight=max(vec3(0.0),outgoingLight+mix(vec3(fibre),noise,.18)*amplitude);
       }
       #include <opaque_fragment>
     `)
 }
}
