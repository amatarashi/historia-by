import {wordBoxes,type PrintBox} from './sheet';
import {withoutFigures,type Figure} from './figures';
import {printedCopy,printAngle,straighten} from './scan';
import {createWorker,OEM,PSM,type Worker as TesseractWorker} from 'tesseract.js';

export type Language='auto'|'rus'|'bel';
type Reading={text:string;confidence:number;boxes:PrintBox[]};
const root=()=>new URL('./ocr/',document.baseURI).href;

// One reader per open notebook. Keep the heavy models off the UI thread.
export class PageReader{
  private neural?:Worker;
  private unavailable=false;
  private legacy?:Promise<TesseractWorker>;
  private alphabet='';
  private closed=false;
  private cancel?:()=>void;

  private async predict(frame:HTMLCanvasElement){
    if(this.closed||this.unavailable||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return;
    try{
      const image=await createImageBitmap(frame);
      if(this.closed){image.close();return;}
      const worker=this.neural??=new Worker(new URL('./print.worker.ts',import.meta.url),{type:'module'});
      return await new Promise<Reading>((resolve,reject)=>{
        this.cancel=()=>reject(Error('Recognition interrupted'));
        const timer=window.setTimeout(this.cancel,55000);
        const finish=()=>{window.clearTimeout(timer);this.cancel=undefined;};
        worker.onerror=()=>{finish();reject(Error('Recognition unavailable'));};
        worker.onmessage=({data})=>{
          finish();
          if(data.error)reject(Error(data.error));
          else resolve(data);
        };
        worker.postMessage({image,root:root()},[image]);
      });
    }catch{
      this.neural?.terminate();this.neural=undefined;
      this.unavailable=true;
    }
  }

  async read(frame:HTMLCanvasElement,figures:Figure[],language:Language):Promise<Reading>{
    const primary=language==='bel'?undefined:await this.predict(withoutFigures(frame,figures));
    if(this.closed)throw Error('Reader closed');
    const belarusian=language==='bel'||(language==='auto'&&/[ўЎіІ]/u.test(primary?.text??'')&&!/[ъщЪЩ]/u.test(primary?.text??''));
    if(!belarusian&&primary&&primary.confidence>=82&&primary.text.length>=8)return primary;
    try{
      const alphabet=belarusian?'bel':language==='rus'?'rus':'rus+bel';
      if(this.legacy&&this.alphabet!==alphabet){
        void this.legacy.then(w=>w.terminate(),()=>{});
        this.legacy=undefined;
      }
      this.alphabet=alphabet;
      this.legacy??=makeFallback(alphabet);
      const worker=await this.legacy;
      if(this.closed)throw Error('Reader closed');
      const other=await readFallback(worker,frame,figures);
      if(!primary?.text)return other;
      if(belarusian&&other.confidence>=65&&other.text.length>=primary.text.length*.72)return other;
      const score=(r:Reading)=>r.confidence*Math.sqrt(r.text.trim().length);
      return score(other)>score(primary)?other:primary;
    }catch(error){
      if(!this.closed&&primary?.text)return primary;
      throw error;
    }
  }
  terminate(){
    this.closed=true;
    this.cancel?.();
    this.neural?.terminate();
    void this.legacy?.then(w=>w.terminate(),()=>{});
  }
}

export async function makeReader(){return new PageReader();}

export function readPrintedPage(reader:PageReader,frame:HTMLCanvasElement,figures:Figure[]=[],language:Language='auto'){
  return reader.read(frame,figures,language);
}

async function makeFallback(language:string){
  const path=root();
  const worker=await createWorker(language,OEM.LSTM_ONLY,{
    workerPath:path+'worker.js',corePath:path+'core.js',langPath:path,
    workerBlobURL:false,errorHandler:()=>{},
  });
  await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO});
  return worker;
}

async function readFallback(reader:TesseractWorker,frame:HTMLCanvasElement,figures:Figure[]=[]){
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
