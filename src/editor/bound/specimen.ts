import type {BookConfig} from '../../core/schema'
import {coverType,drawOrnament} from '../../core/coverLayout'

// Original specimen spreads for pages without imported artwork. Fine,
// continuous rules and curves also make a broken fold easy to spot.
const spreads=[
  {
    title:'The first fold',caption:'Parallel folds',
    text:[
      'Fold a sheet in half. Run the side of a thumbnail along the crease, then open it again. One side of the ridge catches the light. The other side gathers a thin line of shade.',
      'The sheet now has a memory. Hold it loosely by two corners and it will find that fold again. A book begins with this small change in the way a piece of paper rests.'
    ]
  },{
    title:'Against the grain',caption:'Grain direction',
    text:[
      'Take a square of paper and bend it gently into a shallow curve. Turn the square a quarter turn and try again. In one direction the paper gives more easily.',
      'Mark that direction in pencil. When you gather the sheets for a book, keep their grain parallel to the spine. The pages will settle more readily as the book opens.'
    ]
  },{
    title:'Thread and tension',caption:'A woven joint',
    text:[
      'Lay two folded sections together. A length of thread passes through one fold, crosses the gap, then disappears into the next. Look along the back and you can follow its path.',
      'As the needle returns, pull the thread along the spine. The first stitches take up the slack. The last ones leave just enough room for the pages to turn.'
    ]
  },{
    title:'A shifting edge',caption:'Leaf displacement',
    text:[
      'Nest several folded sheets inside each other and tap the folds against the table. The edges opposite the spine form a flight of very small steps.',
      'The outer sheet has farther to travel around the fold. Before trimming the stack, fan it with your thumb. A narrow band of each page comes into view.'
    ]
  },{
    title:'A little space',caption:'Opening angles',
    text:[
      'Place two pieces of board on a strip of cloth. Leave a narrow gap between the boards, then turn one of them back on itself. Watch the cloth sink into the space between them.',
      'Move the boards closer and repeat the turn. A gap that looked generous on the table can disappear entirely as the two edges come together.'
    ]
  },{
    title:'The last impression',caption:'Successive impressions',
    text:[
      'Place a scrap of cloth over the board and rub a bone folder across it. In raking light, the pressed lines appear a shade brighter than their surroundings.',
      'The book is nearly finished. Open it at the middle and let the weight of the boards draw the pages down. The binding takes its shape between your hands.'
    ]
  }
]
export function sampleInk(paper:string){
  const channel=(i:number)=>{
    const v=parseInt(paper.slice(i,i+2),16)/255
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
  }
  return .2126*channel(1)+.7152*channel(3)+.0722*channel(5)<.19?'#fff9e8':'#24271f'
}

type Pen=CanvasRenderingContext2D

// Trace the successive sections of a bent strip. Each family has a
// different silhouette, all in the same square plate coordinates.
const paths=new Map<number,Path2D>()
function platePath(id:number){
  const cached=paths.get(id)
  if(cached)return cached
  const path=new Path2D()
  const count=31,steps=58
  for(let i=0;i<count;i++){
    const t=i/(count-1),q=2*t-1,a=t*Math.PI
    for(let k=0;k<=steps;k++){
      const u=k/steps,v=u*2-1
      let px=v,py=q
      switch(id){
        case 0:
          px=.82*v+.17*q
          py=.46*q-.21*v+.33*Math.sin(Math.PI*(v+.41*q))
          break
        case 1:
          px=.6*q+.23*Math.sin(v*Math.PI+.78*q)
          py=v*.85+.12*q
          break
        case 2:
          px=.82*Math.sin(v*Math.PI)*Math.cos(.95*q)+.13*q
          py=.53*Math.sin(v*2*Math.PI+q*.84)+.29*q
          break
        case 3:
          px=.72*v+.23*q
          py=.7*q*(.37+.63*u)-.44*Math.sin(u*Math.PI)+.2
          break
        case 4:
          px=.85*u*Math.cos(a)+.07*q
          py=.47-1.35*u*Math.sin(a)-.36*Math.sin(Math.PI*u)*Math.sin(a)
          break
        default:
          px=.84*Math.cos(2*Math.PI*u)*Math.cos(a)-.31*Math.sin(2*Math.PI*u)*Math.sin(a)
          py=.84*Math.cos(2*Math.PI*u)*Math.sin(a)+.31*Math.sin(2*Math.PI*u)*Math.cos(a)
      }
      if(k)path.lineTo(px,py)
      else path.moveTo(px,py)
    }
  }
  paths.set(id,path)
  return path
}
function plate(ctx:Pen,id:number,x:number,y:number,size:number){
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size/2,size/2)
  ctx.lineWidth=.0085
  ctx.lineCap='round'
  ctx.stroke(platePath(id))
  ctx.restore()
}

function bodyLines(ctx:Pen,paragraphs:string[],width:number){
  const lines:string[]=[]
  for(const text of paragraphs){
    if(lines.length)lines.push('')
    let line=''
    for(const word of text.split(' ')){
      const next=line?line+' '+word:word
      if(line&&ctx.measureText(next).width>width){
        lines.push(line)
        line=word
      }else line=next
    }
    if(line)lines.push(line)
  }
  return lines
}
export function printSpecimen(ctx:Pen,c:BookConfig,index:number,gutter:number){
  const {width:w,height:h}=ctx.canvas
  const s=Math.min(w/640,h/572),outer=Math.max(56*s,w*.072)
  const left=outer+(index%2?0:gutter),width=w-2*outer-gutter,cx=left+width*.5
  const ink=sampleInk(c.paperColor)
  ctx.save()
  ctx.fillStyle=ctx.strokeStyle=ink
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  if(index===0){
    const font=(n:number)=>n+'px Georgia,serif'
    const plan=coverType(c.title,width,h,c.ornament,(size,text)=>{
      ctx.font=font(size)
      return ctx.measureText(text).width
    })
    ctx.font=font(plan.font)
    plan.lines.forEach((line,i)=>ctx.fillText(line,cx,plan.first+i*plan.step,width))
    ctx.font=font(17*s)
    ctx.fillText(c.subtitle,cx,h*.126,width)
    ctx.fillText(c.author,cx,h*.886,width)
    if(c.ornament){
      ctx.translate(left,0)
      drawOrnament(ctx,width,h)
    }
  }else{
    const id=Math.floor((index-1)/2)%spreads.length
    const entry=spreads[id]
    const number=String(index+1).padStart(2,'0')
    const verso=index%2===1
    ctx.textAlign=verso?'left':'right'
    ctx.font=16*s+'px Georgia,serif'
    const plateNumber=String(index/2).padStart(2,'0')
    ctx.fillText(verso?'FIELD NOTES':'PLATE  /  '+plateNumber,verso?left:left+width,h*.082,width)
    ctx.lineWidth=s
    ctx.beginPath();ctx.moveTo(left,h*.112);ctx.lineTo(left+width,h*.112);ctx.stroke()
    ctx.textAlign='center'
    ctx.fillText(number,cx,h*.936,width)
    if(verso){
      ctx.textAlign='left'
      ctx.font=41*s+'px Georgia,serif'
      ctx.fillText(entry.title,left,h*.225,width)
      let font=s*23,lines:string[]=[]
      for(let i=0;i<10;i++){
        ctx.font=font+'px Georgia,serif'
        lines=bodyLines(ctx,entry.text,width)
        if(lines.length*font*1.46<=.54*h)break
        font*=.94
      }
      let y=.315*h
      for(const line of lines){
        if(line)ctx.fillText(line,left,y,width)
        y+=font*(line?1.46:.61)
      }
    }else{
      plate(ctx,id,cx,.465*h,Math.min(width*.95,h*.51))
      ctx.font='italic '+22*s+'px Georgia,serif'
      ctx.fillText(entry.caption,cx,h*.794,width)
    }
  }
  ctx.restore()
}
