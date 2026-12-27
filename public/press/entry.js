// Local adapter for the original BookStack and its React runtime.
TURBOPACK.push(["studio.js",990001,e=>{
  // The demo queues its paper texture as soon as BookStack is imported.
  // Studio renders separate sheets. Defer that map until a paper jacket
  // actually requests it, keeping the original loader and URL resolver.
  const texture=studioEmbedded?e.i(48585).K:null
  if(studioEmbedded)window.studioMaps={shared_bump_paper:texture('shared_bump_none')}
  const r=e.i(91788),dom=e.r(57647),book=e.i(76489),base=e.i(67168).I[0]
  const Y=e.i(50016), eE=e.i(72646), y=e.i(63913)
  const velocity={current:{x:0,y:0}}
  function setViewport(){Y.homeStackIsMobileLiveRef.current=!studioEmbedded && innerWidth<900}
  setViewport()
  addEventListener("resize",setViewport)
  // Opening callbacks from module 43181, with the original timing and texture gate.
  function useOpening(read,angle) {
    const nC2=r.useRef(+read), nM2=r.useRef(+read), i12=r.useRef(null), i22=r.useRef(null)
    const oo2=r.useRef(null), oi2=r.useRef(false), oe2=r.useRef(false), on2=r.useRef(false)
    const i52=r.useRef(false), [prepare,os2]=r.useState(read)
  function aP(e10) {
    let t10 = performance.now(), r10 = 0;
    return () => {
      let n10 = performance.now();
      return r10 += e10 ? n10 - t10 : Math.min(n10 - t10, 34), t10 = n10, r10;
    };
  }
    const pn = (0, r.useCallback)(() => {
      null != i12.current && (cancelAnimationFrame(i12.current), i12.current = null), null != i22.current && (cancelAnimationFrame(i22.current), i22.current = null);
    }, []), pi = (0, r.useCallback)((e10) => {
      null != i12.current && (cancelAnimationFrame(i12.current), i12.current = null);
      let t10 = nC2.current, r10 = Y.LOOK_INSIDE_PAGE_MS, n10 = e10 >= 1, i11 = aP(n10), o11 = () => {
        let a10, l10, s10 = Math.min(1, i11() / r10);
        nC2.current = t10 + (e10 - t10) * (n10 ? (a10 = Math.pow(s10, 2.4)) + (l10 = Math.pow(1 - s10, 1.1)) === 0 ? s10 : a10 / (a10 + l10) : (0, eE.B)(s10)), s10 < 1 ? i12.current = requestAnimationFrame(o11) : (nC2.current = e10, i12.current = null);
      };
      i12.current = requestAnimationFrame(o11);
    }, []), po = (0, r.useCallback)(() => {
      oi2.current && oe2.current && on2.current && (oi2.current = false, null != oo2.current && (clearTimeout(oo2.current), oo2.current = null), os2(true), pi(1));
    }, [pi]), pa = (0, r.useRef)(po);
    pa.current = po;
    let pl = (0, r.useCallback)((e10) => {
      null != i22.current && (cancelAnimationFrame(i22.current), i22.current = null);
      let t10 = nM2.current, r10 = e10 >= 1;
      r10 && t10 < 0.5 && (0, y.B)(200);
      let n10 = r10 ? t10 < 0.5 : t10 >= 0.5, i11 = Y.LOOK_INSIDE_COVER_MS, o11 = aP(r10), a10 = () => {
        let l10 = Math.min(1, o11() / i11);
        nM2.current = t10 + (e10 - t10) * (r10 ? l10 * l10 : (0, eE.B)(l10)), n10 && (r10 ? l10 >= 1 : nM2.current <= 5e-3) && (n10 = false, (0, y.J)()), r10 && !oe2.current && nM2.current >= Y.LOOK_INSIDE_PAGE_START_COVER_FRAC && (oe2.current = true, pa.current()), l10 < 1 ? i22.current = requestAnimationFrame(a10) : (nM2.current = e10, i22.current = null, e10 >= 1 && (i52.current = true, oe2.current = true, pa.current()));
      };
      i22.current = requestAnimationFrame(a10);
    }, []);
    let pf = (0, r.useCallback)(() => {
      on2.current = true, pa.current();
    }, []);
    r.useEffect(()=>{
      if (!read && angle>0) {
        oi2.current=oe2.current=on2.current=false
        os2(false)
        nM2.current=angle/180
        nC2.current=0
        book.J()
      } else if (read) {
        if(nC2.current===1 && nM2.current===1 && prepare)return
        oi2.current=true
        os2(true)
        pl(1)
        oo2.current=setTimeout(pf,Y.LOOK_INSIDE_OPEN_TEX_SAFETY_MS)
      } else if (prepare || nC2.current || nM2.current) {
        oi2.current=oe2.current=on2.current=i52.current=false
        os2(false)
        pi(0)
        pl(0)
      }
      return ()=>{pn();clearTimeout(oo2.current)}
    },[read,angle])
    return {lookInsideOpenProgressRef:nC2,lookInsideCoverProgressRef:nM2,
      lookInsidePreparePages:prepare,onLookInsideTopTexturesReady:pf}
  }
  // The loader expects URLs. Reserve distinct colour and mask textures
  // with two single pixels, then install the original canvases before the
  // first draw. No full-size JPEG/PNG encode and subsequent decode.
  function mapSlots(){
    const tile=document.createElement('canvas')
    tile.width=tile.height=1
    const ctx=tile.getContext('2d')
    const slot=fill=>{
      ctx.fillStyle=fill
      ctx.fillRect(0,0,1,1)
      return tile.toDataURL()
    }
    const color=slot('#808080')
    return {NOMAD_diffuse:color,NOMAD_bump:color,NOMAD_foil:slot('#00ff00')}
  }
  function prepareTextures(){
    const loader=e.i(99891).w()
    const paper=texture('shared_bump_paper'),load=loader.load.bind(loader)
    // BookStack requests this map in a group, then individually. A second
    // fetch can transfer and transcode the entire file again. The two
    // consumers change their samplers independently, so share just the
    // decoded pixels within this iframe and give each its own texture.
    let decoded
    loader.load=(url,ready,progress,fail)=>{
      if(url!==paper)return load(url,ready,progress,fail)
      decoded??=new Promise((resolve,reject)=>load(url,resolve,progress,reject))
      decoded.then(map=>ready(map.clone()),fail)
    }
    return loader.init()
  }
  window.mountStudioBook=({pages,artwork,thickness,stackThicknessPct,index,reading,onTurn,onRead,onReady,original=false,settings,createDriver})=>{
    if(!original){
      const material={...base.material.material,thickness,
        bumpMapBase:settings.finish==='cloth'?'shared_bump_buckram':'shared_bump_paper',
        bumpScaleBase:settings.finish==='gloss' ? .008 : settings.finish==='matte' ? .025 : .045,
        foilOpacity:settings.finish==='gloss'?1.35:.45,bumpScaleCustom:.08
      }
      // The adjustable jacket replaces the source model's baked overlay.
      // Rebuild the slots so switching to a paper cover restores its bump.
      window.studioMaps={...mapSlots(),shared_diffuse_overlay:texture('shared_diffuse_none')}
      if(settings.finish==='cloth')window.studioMaps.shared_bump_paper=texture('shared_bump_none')
      const kit=e.i(32369)
      window.studioDriver=createDriver({
        Float32Array,Uint16Array,Group:kit.C9,Mesh:kit.kE,BufferGeometry:kit.ld,BufferAttribute:kit.f5,
        MeshPhongMaterial:kit.Z8,CanvasTexture:kit.Nk,
        Raycaster:kit.zx,Vector2:kit.wq,Vector3:kit.cE,SRGBColorSpace:kit.nj
      })
      const source={...base,stackThicknessPct,tintedLeaves:undefined,folios:undefined,
        pageImages:[],pageCount:settings.pageCount+4,pageColor:settings.paperColor,
        material:{...base.material,material}}
      // Start the shared KTX2 loader while the GLB is being decoded.
      // Its init promise is also used by the first compressed texture.
      const transcoder=prepareTextures()
      dom.createRoot(document.getElementById('root')).render(r.createElement(book.I,{
        books:[source],skipIntro:true,scrollProgress:0,activeBookIndex:0,rotationVelocityRef:velocity,
        isDetailOpen:true,detailBookIndex:0,frameloopPaused:true,
        onFirstBookReady:()=>{
          if(artwork){window.studioArtwork(artwork);artwork=undefined}
          window.studioDriver.loaded()
        }
      }))
      return transcoder
    }
    const books=[base]
    let current=index, opened=reading
    function Viewer(){
      const [page,setPage]=r.useState(index), [read,setRead]=r.useState(reading)
      const opening=useOpening(read,read?180:0)
      const turn=r.useCallback(update=>{
        // Navigation owns the saved position in the standalone demo.
        if(typeof update!=='function') return
        const next=Math.max(0,Math.min(Math.ceil(pages.length/2),update(current)))
        if(next!==current){current=next;setPage(next);onTurn(next)}
      },[])
      window.updateStudioBook=(value,state)=>{
        current=value
        opened=state
        setPage(value)
        setRead(state)
        book.J()
      }
      return r.createElement(book.I,{books,skipIntro:true,scrollProgress:0,activeBookIndex:0,
        rotationVelocityRef:velocity,isDetailOpen:true,detailBookIndex:0,...opening,
        lookInsidePageInteractionOpen:read,lookInsidePageIndex:page,setLookInsidePageIndex:turn,
        onFirstBookReady:onReady,onDetailBookClick:()=>{if(!opened)onRead(true)},
        onLookInsideDragOpen:()=>onRead(true),onLookInsideDragClose:()=>onRead(false)})
    }
    addEventListener('keydown',event=>{
      if(event.key==='Escape')onRead(false)
      if(opened && ['ArrowLeft','ArrowRight'].includes(event.key)){
        event.preventDefault()
        onTurn(Math.min(Math.ceil(pages.length/2),Math.max(0,current+(event.key==='ArrowRight'?1:-1))))
      }
    })
    dom.createRoot(document.getElementById('root')).render(r.createElement(Viewer))
  }
  if(!studioEmbedded){
    document.body.style.background=base.material.palette.backgroundColor
    const controls=document.querySelector('nav')
    const [back,previous,toggle,next]=controls.querySelectorAll('button')
    const last=Math.ceil(base.pageCount/2)
    let index=base.startPage, reading=false
    const update=()=>{
      window.updateStudioBook?.(index,reading)
      toggle.textContent=reading?'闭合书籍':'打开书籍'
      previous.hidden=next.hidden=!reading
      previous.disabled=index<=0
      next.disabled=index>=last
      controls.querySelector('span').textContent=reading?index+' / '+last:''
    }
    const onRead=value=>{reading=value;update()}
    const onTurn=value=>{index=value;update()}
    back.onclick=()=>location.href='../'
    toggle.onclick=()=>onRead(!reading)
    previous.onclick=()=>onTurn(index-1)
    next.onclick=()=>onTurn(index+1)
    window.mountStudioBook({original:true,pages:base.pageImages,thickness:base.material.material.thickness,
      index,reading,onTurn,onRead,onReady:()=>{controls.hidden=false;update()}})
  }
}])
TURBOPACK.push(["studio.js",{otherChunks:[],runtimeModuleIds:[990001]}])
