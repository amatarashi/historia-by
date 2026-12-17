import type {PrintBox} from './sheet';
// Keep a page under the JSON API's 384 kB request limit, including base64 overhead.
const longEdge=2200;
export function scanFrame(source:CanvasImageSource,width:number,height:number,limit=longEdge) {
  const scale=Math.min(1,limit/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(width*scale);
  canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  return canvas;
}

export function compress(page:HTMLCanvasElement):string {
  for(const quality of [.89,.78,.68,.56,.45]) {
    const data=page.toDataURL('image/jpeg',quality).split(',')[1];
    if(data && data.length<=360000)return data;
  }
  if(Math.max(page.width,page.height)<1000)throw Error('Не удалось сжать страницу.');
  return compress(scanFrame(page,page.width*.8,page.height*.8));
}

export async function* readScans(files:File[],remaining:number){
  for(const file of files){
    if(file.size>80*1024*1024)throw Error('Файл больше 80 МБ. Разделите его на части.');
    if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
      const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');
      pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
      const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,useSystemFonts:true});
      try{
        const doc=await task.promise;
        if(doc.numPages>remaining)throw Error('В конспекте не хватит места для этого PDF. Разделите его на части.');
        for(let i=1;i<=doc.numPages;i++){
          const page=await doc.getPage(i);
          const base=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:longEdge/Math.max(base.width,base.height)});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);
          canvas.height=Math.ceil(viewport.height);
          await page.render({canvas,viewport}).promise;
          const content=await page.getTextContent().catch(()=>null);
          const text=content?.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('')
            .replace(/ +\n/g,'\n').replace(/\u0000/g,'').trim();
          const boxes:PrintBox[]=[];
          for(const item of content?.items??[]){
            if(!('str' in item)||!item.str.trim()||item.str.length>120||boxes.length>=1800)continue;
            const [a,b,c,d,x,y]=pdf.Util.transform(viewport.transform,item.transform);
            if(a<=0||d>=0||Math.abs(b)+Math.abs(c)>.01)continue;
            const width=item.width*viewport.scale,height=-d;
            const top=y-height*.82;
            if(x<0||top<0||x+width>canvas.width||top+height>canvas.height)continue;
            boxes.push([Math.floor(x*10000/canvas.width),Math.floor(top*10000/canvas.height),
              Math.floor(width*10000/canvas.width),Math.floor(height*10000/canvas.height),item.str]);
          }
          page.cleanup();
          remaining--;
          yield {canvas,text:text||undefined,boxes};
        }
      }catch(error){
        if(error instanceof Error&&error.name==='PasswordException')throw Error('PDF защищён паролем. Загрузите копию без пароля.');
        if(error instanceof Error&&error.name==='InvalidPDFException')throw Error('PDF повреждён или имеет неверный формат.');
        throw error;
      }finally{await task.destroy();}
    }else{
      if(!remaining--)throw Error('В конспекте уже 120 страниц.');
      const image=new Image();
      image.src=URL.createObjectURL(file);
      try{
        await image.decode();
        yield {canvas:scanFrame(image,image.naturalWidth,image.naturalHeight,2800),text:undefined};
      }finally{ URL.revokeObjectURL(image.src); }
    }
  }
}

// Translation search on a small preview, never on the full-resolution scan.
function alignedDistance(a:Float32Array,b:Float32Array,width:number){
  const height=a.length/width;
  let best=Infinity;
  for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
    let sum=0,offset=0;
    const shift=dy*width+dx;
    const area=(width-10)*(height-10);
    for(let y=5;y<height-5;y++){
      const end=(y+1)*width-5;
      for(let i=y*width+5;i<end;i++)offset+=a[i]-b[i+shift];
    }
    offset/=area;
    for(let y=5;y<height-5;y++){
      const end=(y+1)*width-5;
      for(let i=y*width+5;i<end;i++)sum+=Math.abs(a[i]-b[i+shift]-offset);
    }
    best=Math.min(best,sum/area);
    if(best===0)return 0;
  }
  return best;
}

// Compare patches of print rather than individual strokes. Small shifts in
// the camera then have less effect than a different paragraph in the same layout.
function density(sample:Float32Array,width:number){
  const grid=new Float32Array(sample.length);
  for(let i=width*2+2;i<sample.length-width*2-2;i++){
    let sum=0;
    for(let row=-2;row<=2;row++){
      const n=i+width*row;
      sum+=sample[n-2]+sample[n-1]+sample[n]+sample[n+1]+sample[n+2];
    }
    grid[i]=sum/25;
  }
  return grid;
}

// Compare the central print area, ignoring uniform brightness changes.
export class PageDetector {
  previous?:Float32Array;
  captured?:Float32Array;
  private patches?:Float32Array;
  private drift=0;
  private threshold=0;
  private changed=0;
  stable=0;
  sample(pixels:Uint8ClampedArray,width:number){
    const sample=new Float32Array(pixels.length/4);
    let sum=0;
    for(let i=0;i<sample.length;i++)sum+=sample[i]=pixels[i*4+1];
    for(let i=0;i<sample.length;i++)sample[i]-=sum/sample.length;
    // A blank sheet or smooth shadow between pages re-arms capture.
    let edges=0;
    for(let i=width;i<sample.length;i++){
      if(Math.abs(sample[i]-sample[i-width])>6 || (i%width && Math.abs(sample[i]-sample[i-1])>6))edges++;
    }
    if(edges<sample.length*.001){
      this.retry();
      this.previous=this.patches=undefined;
      return false;
    }
    const variation=sample.reduce((s,x)=>s+Math.abs(x),0)/sample.length;
    const tolerance=Math.max(3,variation*.62);
    const steady=this.previous && alignedDistance(this.previous,sample,width)<tolerance;
    this.previous=sample;
    const grid=density(sample,width);
    if(this.captured){
      const delta=alignedDistance(this.captured,grid,width);
      this.changed=delta>this.threshold?this.changed+1:0;
      if(this.changed>=2||delta>Math.max(4,this.threshold*3))this.retry();
    }
    if(!this.captured&&steady&&this.patches){
      const change=alignedDistance(this.patches,grid,width);
      this.drift=(this.stable*this.drift+change)/(this.stable+1);
    }
    this.patches=grid;
    const different=!this.captured;
    let ink=0;
    for(const value of sample)if(value< -32)ink++;
    this.stable=steady&&different&&sum/sample.length>55&&ink>sample.length*.002?this.stable+1:0;
    return this.stable>=5;
  }
  retry(){this.captured=undefined;this.stable=0;}
  mark(){this.captured=this.patches;this.threshold=Math.max(.08,this.drift*1.55);this.changed=0;this.stable=0;}
}

// Fit a baseline to rows of print on a small preview, ignoring broad shadows.
export function printAngle(frame:HTMLCanvasElement){
  const preview=scanFrame(frame,frame.width,frame.height,900);
  const {width:w,height:h}=preview;
  const data=preview.getContext('2d')!.getImageData(0,0,w,h).data;
  const points:number[]=[];
  for(let y=Math.ceil(h*.09);y<h*.91;y++)for(let x=Math.ceil(w*.09);x<w*.91;x++){
    const i=4*(y*w+x)+1;
    if(data[i]<180&&data[i-4*w]-data[i]>42)points.push(x,y);
  }
  if(points.length<500)return 0;
  const pad=Math.ceil(w*.16);
  const histogram=new Uint32Array(h+2*pad);
  function score(slope:number){
    histogram.fill(0);
    for(let i=0;i<points.length;i+=2)histogram[pad+Math.round(points[i+1]-slope*points[i])]++;
    let total=0;
    for(const n of histogram)total+=n*n;
    return total;
  }
  const straight=score(0);
  let best=straight,slope=0;
  for(let n=-30;n<=30;n++){
    const value=score(n*.005);
    if(value>best){slope=n*.005;best=value;}
  }
  if(best<straight*1.14)return 0;
  const coarse=slope;
  for(let n=-4;n<=4;n++){
    const value=score(coarse+n*.001);
    if(value>best){slope=coarse+n*.001;best=value;}
  }
  return Math.atan(slope);
}

// Work only on the OCR copy. The master photo and diagram coordinates stay intact.
export function straighten(frame:HTMLCanvasElement,angle:number){
  const w=frame.width,h=frame.height;
  const scale=Math.max(1,Math.min(2.2,2300/Math.max(w,h)));
  if(!angle&&scale===1)return frame;
  const canvas=document.createElement('canvas');
  const sin=Math.abs(Math.sin(angle)),cos=Math.cos(angle);
  canvas.width=Math.ceil((w*cos+h*sin)*scale);
  canvas.height=Math.ceil((h*cos+w*sin)*scale);
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.rotate(-angle);ctx.scale(scale,scale);
  ctx.drawImage(frame,-w/2,-h/2);
  return canvas;
}

// Mask an edge only when most sample rays agree on a straight transition
// from a dark surface to light paper. Keep pages with uncertain borders intact.
function maskDesk(data:Uint8ClampedArray,w:number,h:number){
  for(const vertical of [true,false])for(const reverse of [true,false]){
    const length=vertical?h:w,depth=vertical?w:h;
    const index=(u:number,v:number)=>{
      const x=reverse?depth-1-v:v;
      return 4*(vertical?u*w+x:x*w+u);
    };
    const hits:{u:number;v:number}[]=[];
    for(let n=0;n<41;n++){
      const u=Math.floor(length*(.2+.6*n/40));
      const outside=data[index(u,0)+1];
      if(outside>160)continue;
      for(let v=1;v<depth*.25;v++){
        const i=index(u,v);
        if(data[i+1]<Math.max(136,outside+35)||Math.abs(data[i]-data[i+2])>40)continue;
        if(v>=3)hits.push({u,v});
        break;
      }
    }
    if(hits.length<32)continue;
    const a=hits.reduce((s,p)=>s+p.u,0)/hits.length;
    const b=hits.reduce((s,p)=>s+p.v,0)/hits.length;
    const slope=hits.reduce((s,p)=>s+(p.u-a)*(p.v-b),0)/hits.reduce((s,p)=>s+(p.u-a)**2,0);
    const edge=(u:number)=>Math.round(b+(u-a)*slope);
    if(Math.abs(slope)>.2||hits.some(p=>Math.abs(p.v-edge(p.u))>Math.max(4,depth*.006)))continue;
    for(let u=0;u<length;u++){
      const end=Math.min(depth,edge(u)+2);
      for(let v=0;v<end;v++){
        const i=index(u,v);
        data[i]=data[i+1]=data[i+2]=255;
      }
    }
  }
}

// Keep every printed mark, including unclassified pictures. Estimate the
// paper once per page so photographs retain their internal tonal range.
export function facsimile(frame:HTMLCanvasElement){
  const copy=scanFrame(frame,frame.width,frame.height,Math.max(frame.width,frame.height));
  const {width:w,height:h}=copy;
  const ctx=copy.getContext('2d')!;
  const image=ctx.getImageData(0,0,w,h),data=image.data;
  maskDesk(data,w,h);
  const levels=new Uint32Array(256);
  for(let i=1;i<data.length;i+=4*17)levels[data[i]]++;
  let paper=255,needed=w*h*.21/17;
  while(paper>0&&(needed-=levels[paper])>0)paper--;
  if(paper>145){
    let r=0,b=0,count=0;
    for(let i=0;i<data.length;i+=4*17){
      if(Math.abs(data[i+1]-paper)>5||Math.abs(data[i]-data[i+2])>75)continue;
      r+=data[i];b+=data[i+2];count++;
    }
    if(count){
      const gain=[r/count,paper,b/count].map(v=>Math.max(1,258/v));
      for(let i=0;i<data.length;i+=4){
        for(let c=0;c<3;c++)data[i+c]*=gain[c];
      }
    }
  }
  ctx.putImageData(image,0,0);
  const angle=printAngle(copy);
  return angle?straighten(copy,angle):copy;
}

// Normalise illumination for recognition.
export function printedCopy(frame:HTMLCanvasElement){
  const {width:w,height:h}=frame;
  const copy=document.createElement('canvas');
  copy.width=w;copy.height=h;
  const ctx=copy.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(frame,0,0);
  const pixels=ctx.getImageData(0,0,w,h);
  const data=pixels.data;
  maskDesk(data,w,h);
  // Estimate the paper colour from the bright pixels in each tile. A single
  // downsampled pixel could land on a letter and erase the text around it.
  const tile=48;
  const bins=new Uint32Array(256);
  for(let y=0;y<h;y+=tile)for(let x=0;x<w;x+=tile){
    const bottom=Math.min(h,y+tile),right=Math.min(w,x+tile);
    bins.fill(0);
    for(let row=y;row<bottom;row+=2){
      for(let col=x;col<right;col+=2)bins[data[(row*w+col)*4+1]]++;
    }
    let background=255,needed=Math.ceil((right-x)*(bottom-y)*.05);
    while(background>40&&(needed-=bins[background])>0)background--;
    const factor=270/background;
    for(let row=y;row<bottom;row++){
      for(let i=4*(row*w+x);i<4*(row*w+right);i+=4){
        const gray=(data[i]+2*data[i+1]+data[i+2])/4;
        data[i]=data[i+1]=data[i+2]=Math.max(0,(gray*factor-245)*1.25+245);
      }
    }
  }
  ctx.putImageData(pixels,0,0);
  return copy;
}

export function samePrint(previous:string,current:string){
  const clean=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const a=clean(previous),b=clean(current);
  return !!a&&a===b;
}

// A sleeve reflection clips the paper and breaks up strokes on the same row.
// Look for bright runs beside ordinary paper and print, not just white pixels.
export function glareArea({data,width,height}:Pick<ImageData,'data'|'width'|'height'>){
  const step=Math.max(1,Math.floor(width/450));
  const size=Math.floor(width/step);
  const light=new Uint8Array(size);
  const clipped=new Uint8Array(size);
  const reach=Math.ceil(size*.15);
  let area=0;
  for(let y=Math.floor(height*.03);y<height*.97;y+=step){
    for(let x=0;x<size;x++){
      const i=4*(y*width+x*step);
      const r=data[i],g=data[i+1],b=data[i+2];
      light[x]=(r+2*g+b)/4;
      clipped[x]=Number(light[x]>=249&&Math.min(r,g,b)>=235);
    }
    for(let x=0;x<size;){
      if(!clipped[x]){x++;continue;}
      const start=x;
      while(x<size&&clipped[x])x++;
      const span=x-start;
      if(span<size*.04||span>size*.88)continue;
      let paper=0,strokes=0,white=0;
      const left=Math.max(0,start-reach),right=Math.min(size,x+reach);
      for(let j=left;j<right;j++){
        if(j>=start&&j<x)continue;
        if(light[j]>=145&&light[j]<=242)paper++;
        else if(light[j]<130&&j>left&&j!==x&&light[j-1]>=130)strokes++;
        else if(clipped[j])white++;
      }
      const neighbors=right-left-span;
      if(paper>neighbors*.32&&strokes>=3&&white<neighbors*.35)area+=span;
    }
  }
  return area*step/(size*height);
}

// The central crop avoids sharp desk or paper borders dominating the focus score.
function sharpness({data,width,height}:ImageData){
  const stride=width*4;
  let edges=0,energy=0;
  for(let y=Math.floor(height*.15)*stride;y<data.length*.85;y+=stride*2){
    for(let i=y+Math.floor(width*.15)*4+1;i<y+stride*.85;i+=8){
      const lap=Math.abs(4*data[i]-data[i-4]-data[i+4]-data[i-stride]-data[i+stride]);
      if(lap>10){edges++;energy+=Math.min(lap,255);}
    }
  }
  return edges>40?energy/edges:0;
}

export async function bestFrame(view:HTMLVideoElement){
  const preview=document.createElement('canvas');
  const scale=Math.min(1,1200/Math.max(view.videoWidth,view.videoHeight));
  preview.width=Math.round(view.videoWidth*scale);
  preview.height=Math.round(view.videoHeight*scale);
  const ctx=preview.getContext('2d',{willReadFrequently:true})!;
  let frame:HTMLCanvasElement|undefined,score=-1,glare=Infinity;
  for(let i=0;i<6;i++){
    if(i)await new Promise(resolve=>window.setTimeout(resolve,65));
    if(!view.videoWidth||view.readyState<2)break;
    ctx.drawImage(view,0,0,preview.width,preview.height);
    const pixels=ctx.getImageData(0,0,preview.width,preview.height);
    const focus=sharpness(pixels);
    const reflection=glareArea(pixels);
    // Prefer a usable, clear exposure over a sharper one with missing text.
    const rank=(sharp:number,area:number)=>sharp<21?0:area>=.0007?1:2;
    const quality=rank(focus,reflection),best=rank(score,glare);
    if(quality>best||(quality===best&&focus-reflection*1000>score-glare*1000)){
      glare=reflection;
      score=focus;
      frame??=scanFrame(view,view.videoWidth,view.videoHeight,2800);
      if(i)frame.getContext('2d')!.drawImage(view,0,0,frame.width,frame.height);
    }
  }
  return {frame,score,glare:glare>=.0007};
}
