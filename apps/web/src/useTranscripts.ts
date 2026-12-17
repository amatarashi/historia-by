import type {PrintBox} from './sheet';
import type {Figure} from './figures';
import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import type {Language,PageReader} from './ocr';
import {call} from './api';

export type ScanPage={figures:Figure[];image:string;text:string|null};
type Job={page:string;frame?:HTMLCanvasElement;figures?:Figure[];image?:string;text?:string};
export async function decodeScan(image:string){
  const original=new Image();
  original.src='data:image/jpeg;base64,'+image;
  await original.decode();
  const frame=document.createElement('canvas');
  frame.width=original.naturalWidth;frame.height=original.naturalHeight;
  frame.getContext('2d')!.drawImage(original,0,0);
  return frame;
}

export function useTranscripts(group:string,note:string,initial:string[]){
  const cache=useQueryClient();
  const [unread,setUnread]=useState(initial);
  const [queue,setQueue]=useState<Job[]>([]);
  const [warning,warn]=useState('');
  const worker=useRef<Promise<PageReader>|null>(null);
  const [language,setLanguage]=useState<Language>('auto');
  const current=queue[0];
  const positions=useRef(new Map<string,PrintBox[]>());


  async function store(page:string,text:string,manual=false){
    await call('teacher.noteText',{group,note,page,text,manual});
    setUnread(list=>list.filter(id=>id!==page));
    const key=['note-image',group,note,page,true];
    await cache.cancelQueries({queryKey:key});
    cache.setQueryData<ScanPage>(key,old=>old?{...old,text}:undefined);
    if(!cache.getQueryData(key))void cache.invalidateQueries({queryKey:key});
  }

  function warmUp(){
    const loading=worker.current??=import('./ocr').then(m=>m.makeReader());
    void loading.catch(()=>{if(worker.current===loading)worker.current=null;});
  }

  async function recognize(frame:HTMLCanvasElement,figures:Figure[]){
    const ocr=await import('./ocr');
    worker.current??=ocr.makeReader();
    let timer:number|undefined;
    try{
      const timeout=new Promise<never>((_,reject)=>{
        timer=window.setTimeout(()=>reject(Error('timeout')),90000);
      });
      return await Promise.race([worker.current.then(w=>ocr.readPrintedPage(w,frame,figures,language)),timeout]);
    }catch{
      void worker.current?.then(w=>w.terminate(),()=>{});
      worker.current=null;
      throw Error('Не удалось прочитать лист. Проверьте соединение и повторите сканирование.');
    }finally{window.clearTimeout(timer);}
  }

  function enqueue(jobs:Job[]){
    warn('');
    // Keep only the active page and the next one at camera resolution.
    setQueue(list=>list.concat(jobs.map((job,i)=>list.length+i<2?job:{...job,frame:undefined})));
  }

  useEffect(()=>()=>{void worker.current?.then(w=>w.terminate(),()=>{});},[]);
  useEffect(()=>{
    if(!current)return;
    let cancelled=false;
    const {page}=current;
    async function run(){
      let text=current.text;
      if(!text){
        const saved=current.image?undefined:await call<ScanPage>('teacher.notePage',{group,note,page});
        if(cancelled)return;
        // A previous noteText request may have succeeded despite a lost response.
        if(saved&&saved.text!==null){
          cache.setQueryData(['note-image',group,note,page,true],saved);
          setUnread(list=>list.filter(id=>id!==page));
          return;
        }
        const {image,figures}=saved??current;
        const ocr=await import('./ocr');
        if(cancelled)return;
        worker.current??=ocr.makeReader();
        if(!current.frame&&!image)throw Error('Снимок страницы недоступен.');
        const frame=current.frame??await decodeScan(image!);
        const reader=await worker.current;
        if(cancelled)return;
        const result=await ocr.readPrintedPage(reader,frame,figures??[],language);
        if(!cancelled)positions.current.set(page,result.boxes);
        text=result.text;
        if(!cancelled&&(result.confidence<55||text.replace(/[^а-яёіўa-z0-9]/gi,'').length<8)){
          warn('Мало читаемого текста. Сверьте страницу с листом перед публикацией.');
        }
      }
      if(!cancelled)await store(page,text);
    }
    const timer=window.setTimeout(fail,90000);
    function fail(){
      if(cancelled)return;
      cancelled=true;
      window.clearTimeout(timer);
      void worker.current?.then(w=>w.terminate(),()=>{});
      worker.current=null;
      setUnread(list=>Array.from(new Set([...list,page])));
      warn('Не удалось распознать часть страниц. Снимки сохранены. Можно повторить распознавание.');
      setQueue(list=>list.slice(1));
    }
    void run().then(()=>{
      if(!cancelled){window.clearTimeout(timer);setQueue(list=>list.slice(1));}
    },fail);
    return ()=>{cancelled=true;window.clearTimeout(timer);};
  },[current,group,note]);
  return {language,setLanguage,positions:positions.current,unread,warmUp,recognize,enqueue,pending:queue.length,warning,store};
}
