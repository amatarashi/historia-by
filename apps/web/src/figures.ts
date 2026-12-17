// Coordinates are fractions of the original sheet. 'at' is the share of
// printed lines above the picture, so small wording edits keep its location.
export type Figure={x:number;y:number;w:number;h:number;at:number;side:'left'|'right'|'center'};
type Box={left:number;top:number;right:number;bottom:number};

export function findFigures(source:HTMLCanvasElement):Figure[]{
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,900/Math.max(source.width,source.height));
  const w=canvas.width=Math.round(source.width*scale),h=canvas.height=Math.round(source.height*scale);
  if(w<80||h<80)return [];
  const ctx=canvas.getContext('2d')!;
  ctx.drawImage(source,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const ink=new Uint8Array(w*h);
  const outlines=new Uint8Array(w*h);
  const short=Math.min(w,h);
  // Estimate the colour cast of the paper from bright samples. Under a warm
  // lamp the entire page can otherwise be classified as one coloured region.
  const reds:number[]=[],blues:number[]=[];
  for(let i=0;i<w*h;i+=97){
    const k=4*i,g=pixels[k+1];
    if(g<130||Math.abs(pixels[k]-pixels[k+2])>75)continue;
    reds.push(pixels[k]-g);blues.push(pixels[k+2]-g);
  }
  const median=(values:number[])=>values.sort((a,b)=>a-b)[values.length>>1]??0;
  const red=median(reds),blue=median(blues);
  const margin=1;
  // Local white estimate lets an unevenly lit sheet retain pencil and ink edges.
  for(let y=margin;y<h-margin;y+=24)for(let x=margin;x<w-margin;x+=24){
    const bottom=Math.min(h-margin,y+24),right=Math.min(w-margin,x+24);
    let white=0;
    for(let j=y;j<bottom;j+=2)for(let i=x;i<right;i+=2)
      white=Math.max(white,pixels[(j*w+i)*4+1]);
    for(let j=y;j<bottom;j++)for(let i=x;i<right;i++){
      const n=j*w+i,k=n*4,r=pixels[k],g=pixels[k+1],b=pixels[k+2];
      const tint=Math.max(r-red,g,b-blue)-Math.min(r-red,g,b-blue);
      const contrast=Math.max(Math.abs(g-pixels[k-3]),Math.abs(g-pixels[k-4*w+1]));
      if((r+2*g+b)/4<Math.max(90,white-36)||tint>30)ink[n]=1;
      if(contrast>15||(r+2*g+b)/4<white-22||tint>32)outlines[n]=1;
    }
  }

  // Recover long pale outlines and dashed borders without thickening the
  // gaps between rows of small print. Require a clear strip beside the line.
  const span=Math.max(22,Math.floor(short*.064));
  const rules=new Uint8Array(w*h);
  for(const step of [1,w]){
    const across=step===1?w:1;
    const length=step===1?w:h,lines=step===1?h:w;
    for(let i=4;i<lines-4;i++){
      const origin=i*across;
      let hits=0,above=0,below=0;
      for(let j=1;j<length-1;j++){
        const p=origin+j*step;
        hits+=outlines[p];above+=outlines[p-4*across];below+=outlines[p+4*across];
        if(j>span){
          const q=p-span*step;
          hits-=outlines[q];above-=outlines[q-4*across];below-=outlines[q+4*across];
        }
        if(j<span||hits<span*.39)continue;
        if(above+below>span*.10)continue;
        if(step===1&&outlines[p-2*across]&&outlines[p+2*across])continue;
        rules[p-Math.floor(span/2)*step]=1;
      }
    }
  }

  // Bridge small breaks in faint lines before collecting components. Keep
  // the original ink map for measuring the printed lines below the drawing.
  const strokes=ink.slice();
  for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const i=y*w+x;
    if(!ink[i])continue;
    for(const step of [1,w]){
      if(ink[i+step])continue;
      if(ink[i+2*step])strokes[i+step]=1;
      else if(ink[i+3*step])strokes[i+step]=strokes[i+2*step]=1;
    }
  }

  // A fine ink stroke has lighter paper on both sides, unlike a shadow.
  // Check across the stroke so slanted and curved contours survive scaling.
  for(let y=3;y<h-3;y++)for(let x=3;x<w-3;x++){
    const n=y*w+x,k=4*n+1;
    if(ink[n])continue;
    const light=pixels[k]+9;
    if((pixels[k-12]>light&&pixels[k+12]>light)||
       (pixels[k-12*w]>light&&pixels[k+12*w]>light))strokes[n]=1;
  }

  // Connected strokes taller than ordinary print are picture candidates.
  const queue=new Int32Array(w*h);
  // A halftone drawing may consist of hundreds of isolated marks. Group
  // nearby small components on a coarse grid without joining ordinary words.
  const cell=Math.max(6,Math.round(short*.016));
  const cols=Math.ceil(w/cell),rows=Math.ceil(h/cell);
  const texture=new Uint16Array(cols*rows);
  const blocks=new Uint8Array(cols*rows);
  const boxes:Box[]=[];
  function collect(left:number,top:number,right:number,bottom:number){
    const gap=Math.ceil(short*.027);
    for(let i=boxes.length-1;i>=0;i--){
      const b=boxes[i];
      if(b.left>right+gap||b.right<left-gap||b.top>bottom+gap||b.bottom<top-gap)continue;
      left=Math.min(left,b.left);right=Math.max(right,b.right);
      top=Math.min(top,b.top);bottom=Math.max(bottom,b.bottom);
      boxes.splice(i,1);
    }
    boxes.push({left,top,right,bottom});
  }
  const offsets=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
  for(const mask of [strokes,rules])for(let n=0;n<ink.length;n++){
    if(mask[n]!==1)continue;
    let left=w,right=0,top=h,bottom=0,size=1;
    queue[0]=n;mask[n]=2;
    for(let a=0;a<size;a++){
      const p=queue[a],x=p%w,y=Math.floor(p/w);
      left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
      for(const delta of offsets)if(mask[p+delta]===1){mask[p+delta]=2;queue[size++]=p+delta;}
    }
    const width=right-left+1,height=bottom-top+1;
    if(mask===rules){
      if(Math.max(width,height)>short*.065&&Math.max(width,height)<short*.8){
        const ext=Math.floor(span*.45);
        collect(Math.max(0,left-(width>height?ext:0)),Math.max(0,top-(width<height?ext:0)),
          Math.min(w-1,right+(width>height?ext:0)),Math.min(h-1,bottom+(width<height?ext:0)));
      }
      continue;
    }
    const tile=Math.floor((top+bottom)/(2*cell))*cols+Math.floor((left+right)/(2*cell));
    if(size>=3&&height<=cell*.64&&width<=cell*.64)texture[tile]++;
    if(width>cell*1.6&&height<cell*1.8)blocks[tile]=1;
    if(height<short*.04||width<short*.024||size<short*.22)continue;
    // A desk visible around a tilted page otherwise joins every text row.
    const edge=left<=2||right>=w-3||top<=2||bottom>=h-3;
    if(width*height>w*h*.82||width>w*.97||height>h*.97||
      (edge&&(width>w*.65||height>h*.65))){
      for(let i=0;i<size;i++)ink[queue[i]]=0;
      continue;
    }
    collect(left,top,right,bottom);
  }
  for(let n=0;n<texture.length;n++){
    if(!texture[n]||blocks[n])continue;
    let size=1,marks=0,left=cols,right=0,top=rows,bottom=0;
    queue[0]=n;blocks[n]=1;
    for(let i=0;i<size;i++){
      const p=queue[i],x=p%cols,y=Math.floor(p/cols);
      marks+=texture[p];
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(const q of [p-1,p+1,p-cols,p+cols]){
        if(!texture[q]||blocks[q]||Math.abs(q%cols-x)>1)continue;
        queue[size++]=q;blocks[q]=1;
      }
    }
    const area=(right-left+1)*(bottom-top+1);
    if(right-left<4||bottom-top<4||marks<24||size<area*.46||area>texture.length*.45)continue;
    collect(left*cell,top*cell,Math.min(w-1,(right+1)*cell),Math.min(h-1,(bottom+1)*cell));
  }
  // A printed photo can be much lighter than a letter. Look for broad
  // patches where even the lighter pixels are darker than nearby paper.
  // Normal text has gaps between strokes and therefore a bright upper quartile.
  const tileSize=9,tw=Math.floor(w/tileSize),th=Math.floor(h/tileSize);
  const tones=new Uint8Array(tw*th),spread=new Uint8Array(tw*th),sample=new Uint8Array(25);
  for(let y=0;y<th;y++)for(let x=0;x<tw;x++){
    let count=0;
    for(let j=0;j<tileSize;j+=2)for(let i=0;i<tileSize;i+=2)
      sample[count++]=pixels[4*((y*tileSize+j)*w+x*tileSize+i)+1];
    tones[y*tw+x]=sample.sort()[18];
    spread[y*tw+x]=sample[18]-sample[2];
  }
  // A small specular highlight must not turn its surrounding paper into
  // a dark ring. Cap the local reference at a representative page white.
  const pageWhite=tones.slice().sort()[Math.floor(tones.length*.9)];
  const photos=new Uint8Array(tones.length);
  for(let y=1;y<th-1;y++)for(let x=1;x<tw-1;x++){
    const p=y*tw+x;
    if(spread[p]>50)continue;
    let paper=0;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
      if(x+i<0||x+i>=tw||y+j<0||y+j>=th)continue;
      paper=Math.max(paper,tones[p+j*tw+i]);
    }
    if(Math.min(paper,pageWhite)-tones[p]>=6)photos[p]=1;
  }
  for(let n=0;n<photos.length;n++){
    if(!photos[n])continue;
    let size=1,left=tw,right=0,top=th,bottom=0;
    queue[0]=n;photos[n]=0;
    for(let i=0;i<size;i++){
      const p=queue[i],x=p%tw,y=Math.floor(p/tw);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(const q of [p-1,p+1,p-tw,p+tw,p-tw-1,p-tw+1,p+tw-1,p+tw+1]){
        if(!photos[q])continue;
        queue[size++]=q;photos[q]=0;
      }
    }
    const width=right-left+1,height=bottom-top+1;
    if(width<5||height<5||width>tw*.88||height>th*.82||size<Math.max(20,(width+height)*1.25))continue;
    collect(left*tileSize,top*tileSize,(right+1)*tileSize-1,(bottom+1)*tileSize-1);
  }
  const pad=Math.ceil(short*.009);
  const drawings=boxes.filter(b=>{
    const width=b.right-b.left,height=b.bottom-b.top;
    const emblem=Math.min(width,height)>short*.042&&Math.max(width,height)<short*.095;
    return emblem||(width*height>w*h*.003&&width*height<w*h*.82&&width>w*.05&&height>short*.035);
  })
    .sort((a,b)=>a.top-b.top||a.left-b.left).slice(0,16);
  if(!drawings.length)return [];
  for(const b of drawings){
    b.left=Math.max(0,b.left-pad);b.right=Math.min(w-1,b.right+pad);
    b.top=Math.max(0,b.top-pad);b.bottom=Math.min(h-1,b.bottom+pad);
    for(let y=b.top;y<=b.bottom;y++)ink.fill(0,y*w+b.left,y*w+b.right+1);
  }
  const lines:number[]=[];
  let previous=-10;
  for(let y=0;y<h;y++){
    let count=0;
    for(let i=y*w;i<(y+1)*w;i++)if(ink[i])count++;
    if(count<w*.018)continue;
    if(y-previous>2)lines.push(y);
    previous=y;
  }
  return drawings.map(b=>{
    const beside=lines.some(y=>y>=b.top&&y<=b.bottom);
    const side=beside&&b.right<w*.52?'left':beside&&b.left>w*.48?'right':'center';
    return {x:b.left/w,y:b.top/h,w:(b.right-b.left+1)/w,h:(b.bottom-b.top+1)/h,
      at:lines.filter(y=>y<b.top).length/Math.max(1,lines.length),side};
  });
}

// Never replace a teacher's existing crop during re-reading.
export function additionalFigures(source:HTMLCanvasElement,saved:Figure[]){
  if(saved.length>=16)return [];
  return findFigures(source).filter(f=>!saved.some(b=>
    f.x<b.x+b.w&&b.x<f.x+f.w&&f.y<b.y+b.h&&b.y<f.y+f.h
  )).slice(0,16-saved.length);
}

export function withoutFigures(source:HTMLCanvasElement,figures:Figure[]){
  if(!figures.length)return source;
  const canvas=document.createElement('canvas');
  const w=canvas.width=source.width,h=canvas.height=source.height;
  const ctx=canvas.getContext('2d')!;
  ctx.drawImage(source,0,0);
  ctx.fillStyle='white';
  for(const f of figures)ctx.fillRect(f.x*w,f.y*h,f.w*w,f.h*h);
  return canvas;
}

// Compare the contents of the crops rather than their position in a shaky frame.
export function pictureSample(frame:HTMLCanvasElement,figures:Figure[]){
  if(!figures.length)return new Uint8ClampedArray();
  const canvas=document.createElement('canvas');
  canvas.width=16;canvas.height=16*figures.length;
  const ctx=canvas.getContext('2d')!;
  ctx.imageSmoothingQuality='high';
  figures.forEach((f,i)=>ctx.drawImage(frame,f.x*frame.width,f.y*frame.height,
    f.w*frame.width,f.h*frame.height,0,i*16,16,16));
  return ctx.getImageData(0,0,canvas.width,canvas.height).data;
}

export function samePictures(a:Uint8ClampedArray,b:Uint8ClampedArray){
  if(a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff+=Math.abs(a[i]-b[i]);
  return !a.length||diff/a.length<10;
}
