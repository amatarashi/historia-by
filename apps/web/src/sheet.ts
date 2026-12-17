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

// Estimate paper colour on a coarse grid. Interpolate between tiles so a
// shadow crossing several lines doesn't leave a checkerboard on the new page.
function paperLevels(data:Uint8ClampedArray,w:number,h:number){
  const step=Math.max(24,Math.round(Math.min(w,h)/22));
  const cols=Math.ceil(w/step),rows=Math.ceil(h/step);
  const levels=new Float32Array(cols*rows);
  const bins=new Uint32Array(256);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    bins.fill(0);
    let count=0;
    for(let y=j*step;y<Math.min(h,(j+1)*step);y+=3)
      for(let x=i*step;x<Math.min(w,(i+1)*step);x+=3){
        bins[data[(y*w+x)*4+1]]++;count++;
      }
    let level=255,left=count*.12;
    while(level>135&&(left-=bins[level])>0)level--;
    levels[j*cols+i]=level;
  }
  const line=new Float32Array(cols);
  return (y:number)=>{
    const row=Math.min(rows-1,Math.max(0,y/step-.5)),j=Math.floor(row);
    for(let i=0;i<cols;i++)line[i]=levels[j*cols+i]*(1-row+j)+levels[Math.min(rows-1,j+1)*cols+i]*(row-j);
    return (x:number)=>{
      const col=Math.min(cols-1,Math.max(0,x/step-.5)),i=Math.floor(col);
      return line[i]*(1-col+i)+line[Math.min(cols-1,i+1)]*(col-i);
    };
  };
}

// Fit each outer paper edge from many scan lines. Require a consistent
// transition from dark desk to pale paper so inner frames aren't trimmed.
function paperEdge(data:Uint8ClampedArray,w:number,h:number,vertical:boolean,reverse:boolean){
  const length=vertical?h:w,depth=vertical?w:h;
  const samples:{along:number;distance:number}[]=[];
  for(let n=0;n<41;n++){
    const along=Math.floor(length*(.16+.68*n/40));
    let dark=0;
    for(let d=0;d<depth*.19;d++){
      const cross=reverse?depth-1-d:d;
      const i=4*(vertical?along*w+cross:cross*w+along);
      if(data[i+1]<112)dark++;
      if(data[i+1]>147&&Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])<36){
        if(d>depth*.012&&dark>d*.72)samples.push({along,distance:d});
        break;
      }
    }
  }
  if(samples.length<32)return null;
  const x=samples.reduce((s,p)=>s+p.along,0)/samples.length;
  const y=samples.reduce((s,p)=>s+p.distance,0)/samples.length;
  const slope=samples.reduce((s,p)=>s+(p.along-x)*(p.distance-y),0)/
    samples.reduce((s,p)=>s+(p.along-x)**2,0);
  const at=(i:number)=>Math.round(y+slope*(i-x))+1;
  if(samples.some(p=>Math.abs(p.distance-at(p.along))>Math.max(4,depth*.006)))return null;
  return at;
}

// A new white sheet with a layer of extracted ink. Unknown scripts, diagrams,
// rules, symbols and low-confidence words stay at their original coordinates.
export function composeSheet(source:HTMLCanvasElement,boxes:PrintBox[]){
  const {width:w,height:h}=source;
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d')!;
  const raw=source.getContext('2d')!.getImageData(0,0,w,h).data;
  const layer=ctx.createImageData(w,h),pixels=layer.data;
  const levels=paperLevels(raw,w,h);
  const left=paperEdge(raw,w,h,true,false),right=paperEdge(raw,w,h,true,true);
  const top=paperEdge(raw,w,h,false,false),bottom=paperEdge(raw,w,h,false,true);
  const bordered=[left,right,top,bottom].filter(Boolean).length>=3;
  // A warm lamp shifts both paper and ink. Estimate the tint of blank
  // margins separately at the left and right instead of stripping pale colours.
  function tintAt(x:number){
    const reds:number[]=[],blues:number[]=[];
    for(let n=0;n<51;n++){
      const i=4*(Math.floor((.1+.8*n/50)*h)*w+x),g=raw[i+1];
      if(g<135||Math.abs(raw[i]-raw[i+2])>65)continue;
      reds.push(raw[i]-g);blues.push(raw[i+2]-g);
    }
    const median=(a:number[])=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]??0;
    return [median(reds),median(blues)];
  }
  const [lr,lb]=tintAt(Math.min(w-1,(bordered?left?.(h/2)??0:0)+Math.floor(.04*w)));
  const [rr,rb]=tintAt(Math.max(0,w-1-(bordered?right?.(h/2)??0:0)-Math.floor(.04*w)));
  pixels.fill(255);
  for(let y=0;y<h;y++){
    const paper=levels(y);
    for(let x=0;x<w;x++){
      if(bordered&&(x<(left?.(y)??0)||x>=w-(right?.(y)??0)||y<(top?.(x)??0)||y>=h-(bottom?.(x)??0)))continue;
      const i=(y*w+x)*4;
      const r=raw[i],g=raw[i+1],b=raw[i+2];
      const gray=(r+2*g+b)/4,colour=Math.max(r,g,b)-Math.min(r,g,b);
      const bg=paper(x);
      const tint=Math.abs(r-g-lr-(rr-lr)*x/w)+Math.abs(b-g-lb-(rb-lb)*x/w);
      if(colour>20&&tint>16){
        pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;
      }else if(gray<bg-13){
        const ink=Math.max(0,(gray*255/bg-240)*1.28+252);
        pixels[i]=pixels[i+1]=pixels[i+2]=ink;
      }
    }
  }
  ctx.putImageData(layer,0,0);
  ctx.font='100px Georgia, serif';
  let typeset=0;
  for(const [left,top,width,height,word] of boxes){
    const x=Math.round(left*w/10000),y=Math.round(top*h/10000);
    const bw=Math.round(width*w/10000),bh=Math.round(height*h/10000);
    if(bh<5||bw<3||x<1||y<1||x+bw>=w||y+bh>=h)continue;
    // Never paint a white rectangle over coloured ink, a table rule or a photo.
    let dark=0,tinted=0,crossing=0;
    let minX=x+bw,minY=y+bh,maxX=x,maxY=y;
    for(let v=y-1;v<=y+bh;v++)for(let u=x-1;u<=x+bw;u++){
      const i=(v*w+u)*4;
      if(pixels[i+1]<160){
        dark++;
        minX=Math.min(minX,u);maxX=Math.max(maxX,u);
        minY=Math.min(minY,v);maxY=Math.max(maxY,v);
        if(v===y-1||v===y+bh||u===x-1||u===x+bw)crossing++;
      }
      if(pixels[i]!==pixels[i+1]||pixels[i]!==pixels[i+2])tinted++;
    }
    if(dark<bw*bh*.035||dark>bw*bh*.55||tinted>bw*bh*.04||crossing>(bw+bh)*.08)continue;
    // OCR boxes sometimes include extra space under the last word of a line.
    // Fit the font to the actual ink instead of stretching it to that padding.
    const m=ctx.measureText(word);
    const sx=(maxX-minX+1)/(m.actualBoundingBoxLeft+m.actualBoundingBoxRight);
    const sy=(maxY-minY+1)/(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent);
    if(!(sx/sy>.65&&sx/sy<1.6))continue;
    ctx.fillStyle='white';ctx.fillRect(x-1,y-1,bw+2,bh+2);
    ctx.save();ctx.translate(minX,minY);ctx.scale(sx,sy);
    ctx.fillStyle='#171715';ctx.fillText(word,m.actualBoundingBoxLeft,m.actualBoundingBoxAscent);
    ctx.restore();typeset++;
  }
  canvas.dataset.typeset=String(typeset);
  return canvas;
}
