// Rebuild from weepwood/weepwood.github.io @ 9ffaa680f61c48cf7e9ac810975143eee2335a0e.
// Only module factories are registered. No Next page entry points run.
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.join(process.argv[2], '_next/static/immutable/chunks')
const files = fs.readdirSync(root).filter(file=>file.endsWith('.js')).sort()
const factories = []
const lookup = new Map()
for (const file of files) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root,file),'utf8'),ts.ScriptTarget.Latest,true)
  function visit(node) {
    if (!ts.isCallExpression(node) || !node.expression.getText(source).endsWith('.push') ||
        !node.expression.getText(source).includes('TURBOPACK') || !node.arguments[0]?.elements) {
      return ts.forEachChild(node,visit)
    }
    let ids = []
    for(const item of node.arguments[0].elements.flatMap(el=>ts.isArrayLiteralExpression(el)?[...el.elements]:[el])){
      if(ts.isNumericLiteral(item)) ids.push(item.text)
      if(ts.isArrowFunction(item)||ts.isFunctionExpression(item)){
        const group={ids,body:item.getText(source)}
        factories.push(group)
        for(const id of ids)lookup.set(id,group)
        ids=[]
      }
    }
  }
  visit(source)
}
const used = new Set()
function include(id){
  const group=lookup.get(id)
  if(!group)throw Error('Missing module '+id)
  if(used.has(group))return
  used.add(group)
  for(const match of group.body.matchAll(/\.(?:i|r|A)\((\d+)\)/g))include(match[1])
}
'76489 67168 57647 91788 50016 48585 19592 72646 63913'.split(' ').forEach(include)
let bundle=fs.readFileSync(path.join(root,files.find(f=>f.startsWith('turbopack-'))),'utf8')
bundle+='\n;globalThis.TURBOPACK.push(["engine.js"'
for(const {ids,body} of factories.filter(g=>used.has(g)))bundle+=','+ids.join(',')+','+body
bundle+=']);'
function patch(before,after){
  if(!bundle.includes(before))throw Error('Unexpected upstream code near '+before)
  bundle=bundle.replaceAll(before,()=>after)
}
patch('"K",0,function(e){let r=`','"K",0,function(e){if(window.studioMaps?.[e])return window.studioMaps[e];let r=`')
for(const file of ['3d/book.glb','_next/','basis/','audio/home','images/presslogo.png','images/covers/'])patch('"/'+file,'"./'+file)
patch('["./images/covers/",','["/images/covers/",')
// Keep the bound page stack active for Studio projects with six or fewer leaves.
patch('ek=ef?eS>1:eS>eR','ek=ef?eS>1:eS>=eR')
patch('["/images/covers/","/images/covers-sm/"],','')
patch('"/images/pages-web/Nomad','"./images/pages-web/Nomad')
// KTX2 textures supply their own mip levels.
// A narrow desktop preview still needs mipmaps for repeated endpaper patterns.
patch('t.minFilter=e?u.VV:u.Q4,t.magFilter=u.VV,t.generateMipmaps=!e,t.anisotropy=r','t.minFilter=(e&&!window.studioParams)||t.isCompressedTexture&&t.mipmaps.length<2?u.VV:u.Q4,t.magFilter=u.VV,t.generateMipmaps=(!e||!!window.studioParams)&&!t.isCompressedTexture,t.anisotropy=r')
patch("onCreated:e=>{let t=e.gl;t.shadowMap.enabled", "onCreated:e=>{window.studioSetup?.(e);let t=e.gl;t.shadowMap.enabled")
// The Studio driver is silent. Avoid starting the demo audio engine
// on the first gesture, when it can block the page turn for hundreds of ms.
patch('function d(){return _||u||(u=!0,l.forEach','function d(){if(window.studioSetup)return!1;return _||u||(u=!0,l.forEach')
// Optional Studio controls. The standalone reader has no editor state.
patch('curlStrength:nm,curlFalloff:nx,stretch:nu','curlStrength:nm*(window.studioParams?.curl??1),tipFoldStrength:window.studioParams?.corner??1,curlFalloff:nx,stretch:nu')
patch('y.cursorLiftOffset=(u?-1:1)*z*eP.current','y.cursorLiftOffset=(u?-1:1)*z*eP.current*(window.studioParams?.hover??1)')
patch('B=D*A.hoverFrac*2,H=', 'B=D*A.hoverFrac*2*(window.studioParams?.hover??1),H=')
patch('y.pageStackSpringTuneRef.current.curveMul,Q=', 'y.pageStackSpringTuneRef.current.curveMul*(window.studioParams?.flex??1),Q=')
patch('y.coverFlapOpenLiveRef.current=c,tE.current=c','y.coverFlapOpenLiveRef.current=c,tE.current=Math.min(1,c*(window.studioParams?.coupling??1))')
// Redistribute the same opening angle across the five cover bones.
patch('eH(n,l,-eo,Ai.current,ea,Ar.current);let e=-eo;', 'eH(n,l,-eo*(1+(eP-1)*(1-(window.studioParams?.bend??1))),Ai.current,ea,Ar.current);let e=-eo;')
patch('let o=e*.8**t;Ai.current.copy', 'let o=e*.8**t*(window.studioParams?.bend??1);Ai.current.copy')
fs.writeFileSync(process.argv[3] || path.join(__dirname,'../public/press/vendor.js'),bundle)
