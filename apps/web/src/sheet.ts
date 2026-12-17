import type {Figure} from './figures';

// Coordinates use ten-thousandths of the source dimensions, independent of JPEG resizing.
export type PrintBox=[number,number,number,number,string];

export function wordBoxes(tsv:string|null,width:number,height:number):PrintBox[]{
  const result:PrintBox[]=[];
  for(const row of tsv?.split('\n')??[]){
    const columns=row.split('\t');
    if(columns[0]!=='5'||!(Number(columns[10])>=82))continue;
    const word=columns[11]?.trim();
    if(!word||word.length>120||!/[\p{L}\p{N}]/u.test(word))continue;
    const [x,y,w,h]=columns.slice(6,10).map(Number);
    if(!(x>=0&&y>=0&&w>=3&&h>=6&&x+w<=width&&y+h<=height))continue;
    result.push([Math.round(x/width*10000),Math.round(y/height*10000),
      Math.floor(w/width*10000),Math.floor(h/height*10000),word]);
    if(result.length===1800)break;
  }
  return result;
}

// The transcript is authoritative, including edits and low-confidence words.
// OCR boxes guide placement only. No pixels from the photographed text are copied.
function lineHints(lines:string[],boxes:PrintBox[]){
  const normal=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  let cursor=0;
  return lines.map(line=>{
    const key=normal(line);
    if(!key)return;
    const matches:PrintBox[]=[];
    let at=0;
    for(let i=cursor;i<Math.min(boxes.length,cursor+8);i++){
      const box=boxes[i],token=normal(box[4]);
      if(!token)continue;
      const start=key.indexOf(token,at);
      if(start<0){
        if(matches.length)break;
        continue;
      }
      at=start+token.length;
      cursor=i+1;matches.push(box);
      if(at===key.length)break;
    }
    if(!matches.length)return;
    return {
      y:Math.min(...matches.map(b=>b[1]))/10000,
      height:Math.max(...matches.map(b=>b[3]))/10000,
    };
  });
}

// Sample the paper only along the perimeter of each selected drawing.
// Preserve coloured pixels and continuous-tone images, including grey photos.
function drawFigure(ctx:CanvasRenderingContext2D,source:HTMLCanvasElement,f:Figure,w:number,h:number){
  const cut=document.createElement('canvas');
  const width=cut.width=Math.max(1,Math.round(f.w*source.width));
  const height=cut.height=Math.max(1,Math.round(f.h*source.height));
  const crop=cut.getContext('2d')!;
  crop.drawImage(source,f.x*source.width,f.y*source.height,f.w*source.width,f.h*source.height,0,0,width,height);
  const image=crop.getImageData(0,0,width,height),p=image.data;
  const corner=(x:number,y:number,c:number)=>{
    const values:number[]=[];
    for(let i=0;i<5;i++)for(let j=0;j<5;j++){
      const n=4*(Math.floor((y?1-.006*i-.001:.006*i+.001)*height)*width+
        Math.floor((x?1-.006*j-.001:.006*j+.001)*width));
      values.push(p[n+c]);
    }
    return values.sort((a,b)=>a-b)[12];
  };
  const paperRGB=[0,1,2].map(c=>[corner(0,0,c),corner(1,0,c),corner(0,1,c),corner(1,1,c)]);
  if(Math.min(...paperRGB[1])>115&&paperRGB[0].every((r,i)=>Math.abs(r-paperRGB[2][i])<76)){
    let paper=0,midtones=0;
    const left=[0,0,0],right=[0,0,0],diff=[0,0,0];
    for(let y=0;y<height;y++){
      for(let c=0;c<3;c++){
        const [tl,tr,bl,br]=paperRGB[c];
        left[c]=tl+(bl-tl)*y/height;right[c]=tr+(br-tr)*y/height;
      }
      for(let x=0;x<width;x++){
        const i=(y*width+x)*4;
        for(let c=0;c<3;c++)diff[c]=left[c]+(right[c]-left[c])*x/width-p[i+c];
        // Rebuild neutral strokes as black ink on white. Keep coloured
        // marks and continuous-tone pictures in their original colours.
        const delta=diff[1];
        if(Math.max(diff[0],diff[1],diff[2])-Math.min(diff[0],diff[1],diff[2])>24)continue;
        if(Math.abs(delta)<12)paper++;
        if(delta>25&&delta<180)midtones++;
        const shade=255-Math.min(255,Math.max(0,delta-5)*6);
        p[i]=p[i+1]=p[i+2]=shade;
      }
    }
    if(paper>width*height*.22&&midtones<width*height*.2)crop.putImageData(image,0,0);
  }
  ctx.drawImage(cut,f.x*w,f.y*h,f.w*w,f.h*h);
  cut.width=0;
}

// Join a word split at a printed line end. Preserve dashes, numbered
// lists, compound prefixes and the teacher's stored transcript.
export function readingText(text:string){
  return text.replace(/([А-ЯЁІЎа-яёіў]{2,})[-\u00ad][ \t]*\r?\n[ \t]*(?=[а-яёіў])/gu,
    (_,part:string)=>/^(военно|общественно|социально|северо|юго|русско|белорусско|польско|немецко|по|из|когда|где|что|кто)$/i.test(part)?part+'-':part);
}

// Work in a fixed page grid. Font sizes and aspect ratios never depend on the
// size of an individual glyph in the photograph.
export function composeSheet(source:HTMLCanvasElement,boxes:PrintBox[],text:string,figures:Figure[]){
  const canvas=document.createElement('canvas');
  const w=1440,h=Math.round(w*Math.min(2,Math.max(.7,source.height/source.width)));
  const ctx=canvas.getContext('2d')!;
  const margin=82;
  const lines=readingText(text).split(/\n+/).map(s=>s.trim().replace(/\s+/g,' ')).filter(Boolean);
  const hints=lineHints(lines,boxes);
  const base=Math.min(39,Math.max(27,Math.floor((h-2*margin)/Math.max(1,lines.length)/1.44)));
  const drawings=figures.map(f=>({...f,x:f.x*w,y:f.y*h,w:f.w*w,h:f.h*h,
    before:Math.round(f.at*lines.length)})).sort((a,b)=>a.y-b.y);
  const runs:{x:number;y:number;value:string;font:string}[]=[];
  let y=margin;
  const family='Arial, sans-serif';
  for(let i=0;i<lines.length;i++){
    const hint=hints[i];
    const title=i===0&&lines[i].length<=56;
    const heading=title||(!/[.!?,;]$/.test(lines[i])&&lines[i].length<44&&(lines[i].length<23||!!hint&&hint.height*h>base*.94));
    const size=title?Math.round(base*1.38):heading?Math.round(base*1.1):base;
    const font=(heading?'bold ':'')+size+'px '+family;
    ctx.font=font;
    const step=Math.ceil(size*1.4);
    if(hint)y=Math.max(y,Math.min(hint.y*h-size*.35,y+h*.13));
    if(!hint&&heading&&!title)y+=base*.65;
    for(const f of drawings){
      if(!hint&&heading&&f.before===i+1&&f.side==='center')y=Math.max(y,f.y-step-24);
      if(f.before===i&&f.side==='center')y=Math.max(y,f.y+f.h+24);
    }
    const words=lines[i].split(' ');
    let start=0;
    while(start<words.length){
      let left=margin,right=w-margin;
      // Keep space for illustrations beside a paragraph. If the remaining
      // column is too narrow, continue below the drawing.
      let below=y;
      for(const f of drawings){
        if(y+size<=f.y-8||y>=f.y+f.h+16)continue;
        if(f.side==='left')left=Math.max(left,f.x+f.w+28);
        else if(f.side==='right')right=Math.min(right,f.x-28);
        else below=Math.max(below,f.y+f.h+24);
        if(right-left<w*.33)below=Math.max(below,f.y+f.h+24);
      }
      if(below>y){y=below;continue;}
      let line='';
      while(start<words.length){
        const next=line?line+' '+words[start]:words[start];
        if(ctx.measureText(next).width>right-left)break;
        line=next;start++;
      }
      if(!line){
        const chars=Array.from(words[start]);
        let n=1;
        while(n<chars.length&&ctx.measureText(chars.slice(0,n+1).join('')).width<=right-left)n++;
        line=chars.slice(0,n).join('');
        words[start]=chars.slice(n).join('');
        if(!words[start])start++;
      }
      runs.push({x:left,y,value:line,font});
      y+=step;
    }
    if(heading)y+=12;
  }
  // Extend long transcripts rather than squeezing or cutting their last lines.
  const height=Math.ceil(Math.max(h,y+margin));
  const scale=Math.min(1,12000/height,Math.sqrt(15000000/(height*w)));
  canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(height*scale);
  ctx.scale(scale,scale);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w+2,height+2);
  ctx.imageSmoothingQuality='high';
  for(const f of figures)drawFigure(ctx,source,f,w,h);
  ctx.fillStyle='#000';ctx.textBaseline='top';
  for(const run of runs){
    ctx.font=run.font;
    ctx.fillText(run.value,run.x,run.y);
  }
  canvas.dataset.typeset=String(text.match(/\S+/g)?.length??0);
  return canvas;
}
