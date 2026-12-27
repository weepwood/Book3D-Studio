// Use the same measured lines for the color and foil plates.
export function titleLayout(title:string,width:number,height:number,measure:(text:string)=>number){
  const lines:string[]=[]
  let line=''
  for(const word of title.trim().split(/\s+/)){
    const next=line?line+' '+word:word
    if(measure(next)<=width){line=next; continue}
    if(line)lines.push(line)
    line=''
    for(const char of word){
      if(line && measure(line+char)>width){lines.push(line);line=''}
      line+=char
    }
  }
  if(line)lines.push(line)
  return {lines,step:Math.min(85*1024/768,height*.38/Math.max(1,lines.length))}
}

export function drawOrnament(ctx:CanvasRenderingContext2D,width:number,height:number){
  ctx.save()
  ctx.translate(width*.5,height*.665)
  const radius=Math.min(width*.175,height*.103)
  ctx.lineWidth=radius*.013
  for(let i=0;i<18;i++){
    ctx.rotate(Math.PI/18)
    ctx.beginPath()
    ctx.ellipse(0,0,radius,radius*.47,0,0,Math.PI*2)
    ctx.stroke()
  }
  ctx.restore()
}
