import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import type {Worker} from 'tesseract.js';
import {call} from './api';

export type ScanPage={image:string;text:string|null};
type Job={page:string;image?:string;text?:string};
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
        const image=current.image??(await call<ScanPage>('teacher.notePage',{group,note,page})).image;
        if(cancelled)return;
        worker.current??=import('./ocr').then(m=>m.makeReader());
        const reader=await worker.current;
        if(cancelled)return;
        const result=await reader.recognize('data:image/jpeg;base64,'+image);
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
  return {unread,enqueue,pending:queue.length,warning,store};
}
