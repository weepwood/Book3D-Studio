// Run in the reading frame. Measure the material UV on the indexed mesh
// used for rendering, independently of grabPath and its prediction table.
export function installGripProbe(){
  const d=window.studioDriver,k=d.kit,ray=new k.Raycaster()
  // Static and moving stacks have different topology. Locate the triangle
  // in the moving face, including its mirrored U on a backward turn.
  function locate(geometry,face,u,v){
    const {index,attributes:{uv},groups}=geometry
    const {start,count}=groups[face]
    for(let i=start;i<start+count;i+=3){
      const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)]
      const [a,b,c]=ids
      const x=uv.getX(a),y=uv.getY(a),bx=uv.getX(b)-x,by=uv.getY(b)-y
      const cx=uv.getX(c)-x,cy=uv.getY(c)-y,area=bx*cy-by*cx
      if(!area)continue
      const p=((u-x)*cy-(v-y)*cx)/area,q=(bx*(v-y)-by*(u-x))/area
      if(Math.min(1-p-q,p,q)>=-1e-6)return {ids,weights:[1-p-q,p,q]}
    }
    throw Error('在纸面上找不到抓取点')
  }
  function project(mesh,{ids,weights}){
    const position=mesh.geometry.attributes.position
    const point=new k.Vector3(),vertex=new k.Vector3()
    ids.forEach((id,i)=>point.addScaledVector(vertex.fromBufferAttribute(position,id),weights[i]))
    point.applyMatrix4(mesh.matrixWorld).project(d.store.camera)
    return {x:(point.x+1)*innerWidth*.5,y:(1-point.y)*innerHeight*.5}
  }
  // Use the same material point at every angle. Round to a CSS pixel,
  // then raycast again to measure the actual pickup.
  window.locatePaper=dir=>{
    const face=+(dir<0)
    const paper=d.book.children.find(o=>o.visible&&o.userData.span?.progress===face)
    const at=locate(paper.geometry,face,face ? .16 : .84,.5)
    const {x,y}=project(paper,at)
    return [Math.round(x),Math.round(y)]
  }
  window.identifyGrip=([x,y])=>{
    ray.setFromCamera(new k.Vector2(2*x/innerWidth-1,1-2*y/innerHeight),d.store.camera)
    const hit=ray.intersectObjects(d.book.children.filter(n=>n.visible),true)[0]
    if(!hit?.object.userData.span||hit.face.materialIndex===2)throw Error('起点未命中纸面')
    const {x:u,y:v}=hit.uv,face=hit.face.materialIndex
    const edge=face?'hi':'lo',layer=hit.object.userData.span[edge]
    const samples=new Map()
    window.sampleHold=async(corner=false)=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
      const {progress,held,frame}=d.snapshot()
      const mesh=d.book.children.find(o=>{
        const span=o.userData.span
        return o.visible&&span&&(corner?span[edge]===layer:span.drag)
      })
      if(!mesh||(!corner&&!held))return {progress,held}
      if(!samples.has(mesh))samples.set(mesh,locate(mesh.geometry,face,u,v))
      return {progress,held,frame,...project(mesh,samples.get(mesh))}
    }
    const {width,height,thickness,pageCount}=d.c
    const gl=d.store.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {u:face?1-u:u,v,face,zoom:window.studioRemember().zoom,w:innerWidth,h:innerHeight,
      c:{width,height,thickness,pageCount},start:d.snapshot().settled,
      renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'}
  }
}
