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

// Reserve separate bands for the running head, title, ornament and author.
// Reflow on each font-size change, so tall Chinese titles can reclaim lines.
export function coverType(title:string,w:number,h:number,ornament:boolean,measure:(px:number,text:string)=>number){
  const unit=Math.min(w/768,h/795)
  const top=h*.224,end=h*(ornament?.535:.744),width=w*.818
  let low=1,high=Math.min(78*w/768,h*.125)
  const wrap=(size:number)=>titleLayout(title,width,h,text=>measure(size,text)).lines
  let font=high,lines=wrap(font)
  if(lines.length*font*1.15>end-top){
    for(let j=0;j<10;j++){
      const mid=.5*(low+high)
      if(wrap(mid).length*mid*1.15>end-top)high=mid
      else low=mid
    }
    font=low;lines=wrap(font)
  }
  const step=font*1.15,first=(top+end-(lines.length-1)*step)*.5
  return {font,lines,step,first,width,unit}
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
