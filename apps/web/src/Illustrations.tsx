import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {useQuery} from '@tanstack/react-query';
import {readingText} from './sheet';
import {Sheet} from './WhiteSheet';
import {call} from './api';
import {additionalFigures,type Figure} from './figures';
import type {ScanPage} from './useTranscripts';

type Source={group:string;note:string;page:string;teacher?:boolean};
type Props={preview?:boolean;text:string|null;figures:Figure[];source:Source};

export function IllustratedText({text,figures,source,preview}:Props){
  const block=useRef<HTMLDivElement>(null);
  const [showLayout,setLayout]=useState(!preview);
  const needsImage=showLayout||!!figures.length;
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    if(!needsImage||!block.current)return;
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{rootMargin:'260px'});
    observer.observe(block.current);
    return ()=>observer.disconnect();
  },[needsImage]);
  const {group,note,page,teacher}=source;
  const scan=useQuery({queryKey:['note-image',group,note,page,teacher],enabled:visible&&needsImage,staleTime:60000,
    gcTime:0,retry:false,queryFn:({signal})=>call<ScanPage>(teacher?'teacher.notePage':'student.notePage',{group,note,page},signal)});
  const [ratio,setRatio]=useState(.707);
  const lines=readingText(text??'').split(/\n+/).filter(line=>line.trim());
  const sorted=[...figures].sort((a,b)=>a.at-b.at||a.y-b.y||a.x-b.x);
  return <div ref={block} className="illustrated-copy">
    <div className="sheet-tools">
      <span>{showLayout?'Белый лист':'Текст и рисунки'}</span>
      {text&&!preview&&<button type="button" onClick={()=>setLayout(!showLayout)}>{showLayout?'Показать текст':'Белый лист'}</button>}
    </div>
    {scan.error&&<button className="btn secondary" onClick={()=>void scan.refetch()}>Загрузить страницу снова</button>}
    {showLayout?visible&&scan.data?<Sheet page={page} scan={scan.data}/>:<div className="sheet-layout"/>:
    !figures.length?<p>{readingText(text??'')}</p>:Array.from({length:lines.length+1},(_,i)=><div className="print-line" key={i}>
      {sorted.filter(f=>Math.round(f.at*lines.length)===i).map((f,j)=>
        <figure key={j} className={'note-figure '+f.side} style={{width:f.w*100+'%',aspectRatio:String(ratio*f.w/f.h),marginLeft:f.side==='center'?f.x*100+'%':undefined}}>
          {visible&&scan.data&&<img alt={'Рисунок '+(sorted.indexOf(f)+1)}
            onLoad={e=>setRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)}
            style={{width:100/f.w+'%',left:-100*f.x/f.w+'%',top:-100*f.y/f.h+'%'}}
            src={'data:image/jpeg;base64,'+scan.data.image}/>}
        </figure>)}
      {lines[i]&&<p>{lines[i]}</p>}
    </div>)}
  </div>;
}

export function FigureEditor({scan,save,cancel}:{
  scan:ScanPage;save:(figures:Figure[])=>void;cancel:()=>void;
}){
  const [list,setList]=useState(scan.figures??[]);
  const original=useRef<HTMLImageElement>(null);
  const [detected,detect]=useState<number|null>(null);
  function autoSelect(){
    const image=original.current;
    if(!image?.naturalWidth)return;
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image,0,0);
    const found=additionalFigures(canvas,list);
    detect(found.length);
    if(found.length)setList([...list,...found]);
  }
  const [box,setBox]=useState<Figure|null>(null);
  const start=useRef<{x:number;y:number}|null>(null);
  function point(e:PointerEvent<HTMLDivElement>){
    const rect=e.currentTarget.getBoundingClientRect();
    const clamp=(v:number)=>Math.min(1,Math.max(0,v));
    return {x:clamp((e.clientX-rect.left)/rect.width),y:clamp((e.clientY-rect.top)/rect.height)};
  }
  function change(index:number,patch:Partial<Figure>){
    setList(list.map((f,i)=>i===index?{...f,...patch}:f));
  }
  const lines=(scan.text??'').split(/\n+/).filter(line=>line.trim());
  return <div className="figure-editor">
    <p>Обведите рисунок пальцем или мышью. Чтобы изменить рамку, удалите её и выделите область заново.</p>
    <div className="figure-select" onPointerDown={e=>{
      if(!e.isPrimary||list.length>=16)return;
      e.currentTarget.setPointerCapture(e.pointerId);start.current=point(e);
    }} onPointerMove={e=>{
      if(!start.current||!e.isPrimary)return;
      const a=start.current,b=point(e);
      const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
      setBox({x,y,w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y),at:y,side:'center'});
    }} onPointerUp={e=>{
      if(!e.isPrimary)return;
      if(box&&box.w>.02&&box.h>.02)setList([...list,box]);
      start.current=null;setBox(null);
    }} onPointerCancel={()=>{start.current=null;setBox(null);}}>
      <img ref={original} onLoad={()=>{if(!scan.figures?.length&&detected===null)autoSelect();}} draggable={false} alt="Разметка рисунков на странице" src={'data:image/jpeg;base64,'+scan.image}/>
      {(box?[...list,box]:list).map((f,i)=><span key={i} style={{top:f.y*100+'%',left:f.x*100+'%',width:f.w*100+'%',height:f.h*100+'%'}}><b>{i+1}</b></span>)}
    </div>
    {list.length<16&&<button className="btn secondary" onClick={autoSelect}>{list.length?'Найти ещё рисунки':'Найти рисунки'}</button>}
    {detected===0&&<p role="status">Новых рисунков не найдено. Выделите нужную область вручную.</p>}
    {list.map((f,i)=><div key={i} className="editor">
      <strong>Рисунок {i+1}</strong>
      <select aria-label={'Расположение рисунка '+(i+1)} value={f.side} onChange={e=>change(i,{side:e.target.value as Figure['side']})}>
        <option value="center">Отдельной строкой</option><option value="left">Слева от текста</option><option value="right">Справа от текста</option>
      </select>
      {!!lines.length&&<select aria-label={'Место рисунка '+(i+1)} value={Math.round(f.at*lines.length)} onChange={e=>change(i,{at:Number(e.target.value)/lines.length})}>
        <option value={0}>В начале страницы</option>
        {lines.map((line,j)=><option key={j} value={j+1}>После «{line.slice(0,42)}»</option>)}
      </select>}
      <button className="btn secondary small" onClick={()=>setList(list.filter((_,j)=>j!==i))}>Убрать рамку</button>
    </div>)}
    <div className="actions"><button className="btn accent" onClick={()=>save(list)}>Сохранить рисунки</button>
      <button className="btn secondary" onClick={cancel}>Отмена</button></div>
  </div>;
}
