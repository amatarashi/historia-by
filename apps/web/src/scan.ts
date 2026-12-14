// Keep a page under the JSON API's 384 kB request limit, including base64 overhead.
const longEdge=2200;
export function scanFrame(source:CanvasImageSource,width:number,height:number) {
  const scale=Math.min(1,longEdge/Math.max(width,height));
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
          page.cleanup();
          remaining--;
          yield {canvas,text};
        }
      }finally{await task.destroy();}
    }else{
      if(!remaining--)throw Error('В конспекте уже 120 страниц.');
      const image=new Image();
      image.src=URL.createObjectURL(file);
      try{
        await image.decode();
        yield {canvas:scanFrame(image,image.naturalWidth,image.naturalHeight),text:undefined};
      }finally{ URL.revokeObjectURL(image.src); }
    }
  }
}

function distance(a:Float32Array,b:Float32Array){
  let sum=0;
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);
  return sum/a.length;
}

// Compare the central print area, ignoring uniform brightness changes.
export class PageDetector {
  previous?:Float32Array;
  captured?:Float32Array;
  stable=0;
  sample(pixels:Uint8ClampedArray){
    const sample=new Float32Array(pixels.length/4);
    let sum=0;
    for(let i=0;i<sample.length;i++)sum+=sample[i]=pixels[i*4+1];
    for(let i=0;i<sample.length;i++)sample[i]-=sum/sample.length;
    const steady=this.previous && distance(this.previous,sample)<3;
    this.previous=sample;
    const different=!this.captured||distance(this.captured,sample)>8;
    this.stable=steady&&different&&sample.some(x=>x< -32)?this.stable+1:0;
    return this.stable>=5;
  }
  mark(){this.captured=this.previous;this.stable=0;}
}
