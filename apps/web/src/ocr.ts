import {wordBoxes} from './sheet';
import {withoutFigures,type Figure} from './figures';
import {printedCopy,printAngle,straighten} from './scan';
import {createWorker,OEM,PSM,type Worker} from 'tesseract.js';

export async function makeReader(){
  const root=new URL('./ocr/',document.baseURI).href;
  const worker=await createWorker('rus+bel',OEM.LSTM_ONLY,{
    workerPath:root+'worker.js',corePath:root+'core.js',langPath:root,
    workerBlobURL:false,errorHandler:()=>{},
  });
  await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO});
  return worker;
}

export async function readPrintedPage(reader:Worker,frame:HTMLCanvasElement,figures:Figure[]=[]){
  const masked=withoutFigures(frame,figures);
  const angle=printAngle(masked);
  const copy=straighten(printedCopy(masked),angle);
  let width=copy.width,height=copy.height;
  const output={text:true,tsv:true};
  let best=(await reader.recognize(copy,{},output)).data;
  copy.width=0;
  // A standalone soft or hard sign is unlikely in ordinary Russian or Belarusian prose.
  const suspect=(s:string)=>/(?:^|\s)[ьъ](?=\s|$)/iu.test(s);
  if(best.confidence<76||best.text.trim().length<20||figures.some(f=>f.w*f.h>.24)||suspect(best.text)){
    await reader.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    try{
      const scale=Math.min(1.6,2800/Math.max(frame.width,frame.height));
      const alternate=document.createElement('canvas');
      alternate.width=Math.round(frame.width*scale);
      alternate.height=Math.round(frame.height*scale);
      alternate.getContext('2d')!.drawImage(frame,0,0,alternate.width,alternate.height);
      const other=(await reader.recognize(alternate,{rotateAuto:true},output)).data;
      const score=(r:typeof best)=>(r.confidence-(suspect(r.text)?25:0))*Math.sqrt(r.text.trim().length);
      const sparse=best.text.trim().length<10;
      if((sparse&&other.text.trim().length>best.text.trim().length&&other.confidence>=40)||score(other)>score(best)){
        best=other;width=alternate.width;height=alternate.height;
      }
      alternate.width=0;
    }finally{await reader.setParameters({tessedit_pageseg_mode:PSM.AUTO});}
  }
  // Rotated TSV coordinates refer to a different canvas. Preserve ink in that case.
  const boxes=angle||best.rotateRadians?[]:wordBoxes(best.tsv,width,height);
  return {boxes,text:best.text.replace(/\u0000/g,'').trim(),confidence:best.confidence};
}
