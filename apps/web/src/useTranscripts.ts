import {withoutFigures,type Figure} from './figures';
import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import type {Worker} from 'tesseract.js';
import {call} from './api';

export type ScanPage={figures:Figure[];image:string;text:string|null};
type Job={page:string;figures?:Figure[];image?:string;text?:string};
export function useTranscripts(group:string,note:string,initial:string[]){
  const cache=useQueryClient();
  const [unread,setUnread]=useState(initial);
  const [queue,setQueue]=useState<Job[]>([]);
  const [warning,warn]=useState('');
  const worker=useRef<Promise<Worker>|null>(null);
  const current=queue[0];

  async function store(page:string,text:string,manual=false){
    await call('teacher.noteText',{group,note,page,text,manual});
    setUnread(list=>list.filter(id=>id!==page));
    const key=['note-image',group,note,page,true];
    await cache.cancelQueries({queryKey:key});
    cache.setQueryData<ScanPage>(key,old=>old?{...old,text}:undefined);
    if(!cache.getQueryData(key))void cache.invalidateQueries({queryKey:key});
  }

  async function recognize(frame:HTMLCanvasElement){
    const ocr=await import('./ocr');
    worker.current??=ocr.makeReader();
    let timer:number|undefined;
    try{
      const timeout=new Promise<never>((_,reject)=>{
        timer=window.setTimeout(()=>reject(Error('timeout')),90000);
      });
      return await Promise.race([worker.current.then(w=>ocr.readPrintedPage(w,frame)),timeout]);
    }catch{
      void worker.current?.then(w=>w.terminate(),()=>{});
      worker.current=null;
      throw Error('Не удалось прочитать лист. Проверьте соединение и повторите сканирование.');
    }finally{window.clearTimeout(timer);}
  }

  function enqueue(jobs:Job[]){
    warn('');
    setQueue(list=>list.concat(jobs));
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
        worker.current??=import('./ocr').then(m=>m.makeReader());
        const reader=await worker.current;
        if(cancelled)return;
        const src='data:image/jpeg;base64,'+image;
        let input:string|HTMLCanvasElement=src;
        if(figures?.length){
          const original=new Image();
          original.src=src;
          await original.decode();
          const canvas=document.createElement('canvas');
          canvas.width=original.naturalWidth;canvas.height=original.naturalHeight;
          canvas.getContext('2d')!.drawImage(original,0,0);
          input=withoutFigures(canvas,figures);
        }
        const result=await reader.recognize(input);
        text=result.data.text.replace(/\u0000/g,'').trim();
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
  return {unread,recognize,enqueue,pending:queue.length,warning,store};
}
