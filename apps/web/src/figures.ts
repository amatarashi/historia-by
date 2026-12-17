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
  const short=Math.min(w,h);
  const margin=1;
  // Local white estimate lets an unevenly lit sheet retain pencil and ink edges.
  for(let y=margin;y<h-margin;y+=24)for(let x=margin;x<w-margin;x+=24){
    const bottom=Math.min(h-margin,y+24),right=Math.min(w-margin,x+24);
    let white=0;
    for(let j=y;j<bottom;j+=2)for(let i=x;i<right;i+=2)
      white=Math.max(white,pixels[(j*w+i)*4+1]);
    for(let j=y;j<bottom;j++)for(let i=x;i<right;i++){
      const n=j*w+i,k=n*4,r=pixels[k],g=pixels[k+1],b=pixels[k+2];
      if((r+2*g+b)/4<Math.max(90,white-36)||Math.max(r,g,b)-Math.min(r,g,b)>45)ink[n]=1;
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

  // Connected strokes taller than ordinary print are picture candidates.
  const queue=new Int32Array(w*h);
  const boxes:Box[]=[];
  const offsets=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
  for(let n=0;n<ink.length;n++){
    if(strokes[n]!==1)continue;
    let left=w,right=0,top=h,bottom=0,size=1;
    queue[0]=n;strokes[n]=2;
    for(let a=0;a<size;a++){
      const p=queue[a],x=p%w,y=Math.floor(p/w);
      left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
      for(const delta of offsets)if(strokes[p+delta]===1){strokes[p+delta]=2;queue[size++]=p+delta;}
    }
    const width=right-left+1,height=bottom-top+1;
    if(height<short*.04||width<short*.024||size<short*.22)continue;
    // A desk visible around a tilted page otherwise joins every text row.
    const edge=left<=2||right>=w-3||top<=2||bottom>=h-3;
    if(width*height>w*h*.82||width>w*.97||height>h*.97||
      (edge&&(width>w*.65||height>h*.65))){
      for(let i=0;i<size;i++)ink[queue[i]]=0;
      continue;
    }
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
  const pad=Math.ceil(short*.009);
  const drawings=boxes.filter(b=>(b.right-b.left)*(b.bottom-b.top)>w*h*.003&&b.right-b.left>w*.05)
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
