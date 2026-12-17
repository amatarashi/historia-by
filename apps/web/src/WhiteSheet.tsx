import {createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {composeSheet,type PrintBox} from './sheet';
import {decodeScan,type ScanPage} from './useTranscripts';
import type {Worker} from 'tesseract.js';

type Layout={paused:boolean;positions:Map<string,PrintBox[]>};
type Reader=(page:string,scan:ScanPage,frame:HTMLCanvasElement,signal:AbortSignal)=>Promise<PrintBox[]>;
const SheetContext=createContext<(Layout&{read:Reader})|null>(null);

// Coordinates live only while a notebook is open. On another device rebuild
// them one visible page at a time without uploading anything or editing text.
export function SheetProvider({positions,paused,children}:Layout&{children:ReactNode}){
  const read=useMemo(()=>{
    let tail=Promise.resolve();
    let worker:Promise<Worker>|undefined;
    let interrupt:(()=>void)|undefined;
    function release(){
      interrupt?.();
      void worker?.then(w=>w.terminate(),()=>{});
      worker=undefined;
    }
    const next:Reader=(page,scan,frame,signal)=>{
      const job=tail.then(async()=>{
        if(signal.aborted)return [];
        const cached=positions.get(page);
        if(cached)return cached;
        const ocr=await import('./ocr');
        if(signal.aborted)return [];
        // Terminating a Tesseract worker need not settle its current task.
        // Unblock subsequent pages on cancellation or a stalled model load.
        let timer:number|undefined;
        const stopped=new Promise<never>((_,reject)=>{
          interrupt=()=>reject(Error('Reading interrupted'));
          timer=window.setTimeout(interrupt,60000);
        });
        try{
          worker??=ocr.makeReader();
          const reader=await Promise.race([worker,stopped]);
          if(signal.aborted)return [];
          const result=await Promise.race([ocr.readPrintedPage(reader,frame,scan.figures??[]),stopped]);
          positions.set(page,result.boxes);
          return result.boxes;
        }finally{
          interrupt=undefined;window.clearTimeout(timer);
        }
      });
      tail=job.then(()=>{},release);
      return job;
    };
    return {next,release};
  },[positions]);
  useEffect(()=>{if(paused)read.release();return read.release;},[read,paused]);
  return <SheetContext.Provider value={{positions,paused,read:read.next}}>{children}</SheetContext.Provider>;
}

export function Sheet({page,scan}:{page:string;scan:ScanPage}){
  const {positions,paused,read}=useContext(SheetContext)!;
  const output=useRef<HTMLDivElement>(null);
  const [zoom,setZoom]=useState(false);
  const [state,status]=useState('Собираю лист…');
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const target=output.current!;
    const controller=new AbortController();
    const {signal}=controller;
    setReady(false);
    async function render(){
      const frame=await decodeScan(scan.image);
      if(signal.aborted)return;
      const draw=(boxes:PrintBox[])=>{
        const canvas=composeSheet(frame,boxes);
        canvas.setAttribute('role','img');
        canvas.setAttribute('aria-label','Белый лист с текстом и рисунками');
        target.replaceChildren(canvas);
      };
      const cached=positions.get(page);
      draw(cached??[]);
      setReady(true);
      if(!cached&&paused){status('Идёт распознавание…');return;}
      if(!cached&&scan.text?.trim()){
        status('Восстанавливаю расположение слов…');
        try{
          const boxes=await read(page,scan,frame,signal);
          if(signal.aborted)return;
          if(boxes.length)draw(boxes);
        }catch{
          if(!signal.aborted)status('Текст сохранён как графика');
          return;
        }
      }
      status('');
    }
    void render().catch(()=>{if(!signal.aborted)status('Не удалось собрать лист. Откройте оригинал.');});
    return ()=>{controller.abort();target.replaceChildren();};
  },[page,scan.image,scan.text,positions,paused,read]);
  function download(){
    output.current?.querySelector('canvas')?.toBlob(blob=>{
      if(!blob){status('Не удалось создать файл.');return;}
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);link.download='Historia-'+page.slice(0,8)+'.png';
      link.click();window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    },'image/png');
  }
  return <>
    <div ref={output} className={'sheet-layout'+(zoom?' enlarged':'')}/>
    {state&&<small aria-live="polite">{state}</small>}
    <div className="sheet-tools sheet-actions">
      <button type="button" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?'Уменьшить':'Увеличить'}</button>
      <button type="button" disabled={!ready} onClick={download}>Скачать PNG</button>
    </div>
  </>;
}
