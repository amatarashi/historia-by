import type {PrintBox} from './sheet';
import {SheetProvider} from './WhiteSheet';
import {FigureEditor,IllustratedText} from './Illustrations';
import {additionalFigures,findFigures,type Figure} from './figures';
import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {BookOpen,Camera,ChevronLeft,ChevronRight,FileUp,Plus,ScanLine,X} from 'lucide-react';
import {ApiError,call,telegram} from './api';
import {compress,readScans} from './scan';
import ScanCamera from './ScanCamera';
import {decodeScan,useTranscripts,type ScanPage} from './useTranscripts';
import './notes.css';

type Note={id:string;title:string;published:boolean;pages:string[];unread?:string[]};
type Props={group:string;teacher?:boolean};
const message=(error:unknown)=>error instanceof Error?error.message:'Не удалось сохранить изменения.';

export default function Notes({group,teacher=false}:Props){
  const [selected,select]=useState<Note|null>(null);
  const [creating,create]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const key=['notes',group,teacher];
  const cache=useQueryClient();
  const notes=useQuery({queryKey:key,queryFn:({signal})=>call<Note[]>(teacher?'teacher.notes':'student.notes',{group},signal)});
  const refresh=()=>cache.invalidateQueries({queryKey:key});
  if(!teacher&&!notes.error&&!notes.data?.length)return null;
  return <section className="section notebook">
    <div className="section-head"><h2>Конспекты к экзамену</h2>
      {teacher&&<button className="btn secondary" onClick={()=>create(!creating)}><Plus size={17}/>{creating?'Свернуть':'Добавить конспект'}</button>}</div>
    {creating&&<form className="editor" onSubmit={async e=>{
      e.preventDefault();
      const title=String(new FormData(e.currentTarget).get('title')).trim();
      if(!title||busy)return;
      setBusy(true);setError('');
      try{
        const doc=await call<Note>('teacher.noteCreate',{group,title});
        select(doc);create(false);void refresh();
      }catch(err){setError(message(err));}finally{setBusy(false);}
    }}>
      <label>Название конспекта<input name="title" placeholder="Например, Билет 1. Древняя Беларусь" required maxLength={100}/></label>
      <button className="btn accent" disabled={busy}>Создать черновик</button>
      {error&&<p role="alert">{error}</p>}
    </form>}
    {notes.error&&<button className="btn secondary" onClick={()=>void refresh()}>Загрузить конспекты ещё раз</button>}
    {teacher&&!creating&&!notes.data?.length&&<p className="hint">Сканируйте листы камерой или добавьте PDF и фотографии. Черновики видны только вам.</p>}
    <div className="list">{notes.data?.map(doc=><button key={doc.id} onClick={()=>select(doc)}>
      <BookOpen size={19}/><strong>{doc.title}</strong><small>{teacher&&(doc.published?'В группе · ':'Черновик · ')}{doc.pages.length} стр.</small>
    </button>)}</div>
    {selected&&<Reader group={group} teacher={teacher} initial={selected} close={()=>{select(null);void refresh();}}/>}
  </section>;
}

const retryable=(err:ApiError)=>['network','server','rate_limited'].includes(err.code);

function Reader({group,teacher,initial,close}:Props&{initial:Note;close:()=>void}){
  const {id:note,title}=initial;
  const [pages,setPages]=useState(initial.pages);
  const [index,show]=useState(0);
  const [drawing,draw]=useState(false);
  const [draft,setDraft]=useState<string|null>(null);
  const [discovered,setDiscovered]=useState<Figure[]>([]);
  const text=useTranscripts(group,note,initial.unread??[]);
  const missing=text.unread.filter(id=>pages.includes(id));
  const [original,setOriginal]=useState(false);
  const [zoom,setZoom]=useState(false);
  const [reading,read]=useState(initial.published);
  const [camera,scan]=useState(false);
  const [retryPage,setRetryPage]=useState<(()=>Promise<void>)|null>(null);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [remove,setRemove]=useState<'page'|'note'|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const files=useRef<HTMLInputElement>(null);
  const pendingFiles=useRef<ReturnType<typeof readScans>|null>(null);
  const stopped=useRef(false);
  const editable=teacher&&!initial.published;
  const page=pages[index];
  const protect=!!(camera||busy||text.pending||retryPage||drawing||draft!==null);
  useEffect(()=>{
    if(!protect)return;
    const app=telegram();
    if(app?.enableClosingConfirmation&&app.disableClosingConfirmation&&app.isVersionAtLeast?.('6.2')){
      app.enableClosingConfirmation();
      return ()=>app.disableClosingConfirmation?.();
    }
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[protect]);
  const image=useQuery({queryKey:['note-image',group,note,page,teacher],enabled:!!page&&!camera&&!busy&&(!reading||!!text.pending),
    gcTime:0,retry:false,queryFn:({signal})=>call<ScanPage>(teacher?'teacher.notePage':'student.notePage',{group,note,page},signal)});
  useEffect(()=>{
    const modal=dialog.current!;
    stopped.current=false;
    modal.showModal();
    return ()=>{stopped.current=true;void pendingFiles.current?.return(undefined);modal.close();};
  },[]);
  useEffect(()=>{if(dialog.current)dialog.current.scrollTop=0;},[page,camera,reading,drawing,retryPage,remove]);
  async function save(canvas:HTMLCanvasElement,embedded?:string,figures=findFigures(canvas),boxes?:PrintBox[]){
    const id=crypto.randomUUID();
    const jpeg=compress(canvas);
    const extracted=embedded!==undefined&&embedded.length<=30000?embedded:undefined;
    const inline=extracted!==undefined&&new Blob([JSON.stringify({figures,text:extracted})]).size+jpeg.length<382000;
    // The server deduplicates by page UUID, including when a response was lost.
    const send=async()=>{
      await call('teacher.noteAdd',{group,note,page:id,image:jpeg,figures,text:inline?extracted:undefined});
      if(boxes?.length)text.positions.set(id,boxes);
      if(!inline)text.enqueue([{page:id,image:jpeg,figures,text:extracted,frame:canvas}]);
      setPages(previous=>[...previous,id]);
      setRetryPage(null);
      if(pages.length===119){scan(false);show(119);read(true);}
    };
    try{await send();}
    catch(err){
      if(err instanceof ApiError&&retryable(err)){
        setRetryPage(()=>send);
        setError(message(err));scan(false);
      }
      throw err;
    }
  }
  const proposedFigures=[...(image.data?.figures??[]),...discovered];
  function chooseFile(camera:boolean){
    const input=files.current;
    if(!input)return;
    input.multiple=!camera;
    input.accept=camera?'image/*':'image/*,application/pdf';
    if(camera)input.setAttribute('capture','environment');
    else input.removeAttribute('capture');
    input.click();
  }
  async function upload(batch:File[]){
    if(!batch.length)return;
    if(batch.length>120-pages.length){setError('Слишком много файлов. Свободных страниц — '+(120-pages.length)+'.');return;}
    read(false);setOriginal(false);
    pendingFiles.current=readScans(batch,120-pages.length);
    await continueUpload(pages.length);
  }
  async function continueUpload(start:number){
    const source=pendingFiles.current;
    if(!source)return;
    stopped.current=false;
    setError('');setBusy('Читаем файлы…');
    let added=0;
    try{
      // Keep the iterator at the next page while the current upload awaits retry.
      while(!stopped.current){
        const next=await source.next();
        if(next.done||stopped.current)break;
        const {canvas,text:embedded,boxes}=next.value;
        setBusy('Сохраняем страницу '+(start+added+1)+'…');
        await save(canvas,embedded,undefined,boxes);
        show(start+added++);
      }
    }catch(err){
      if(err instanceof ApiError&&retryable(err))return;
      setError('Добавлено страниц за эту загрузку — '+added+'. '+(err instanceof DOMException?'Не удалось прочитать файл. Выберите JPEG, PNG или PDF.':message(err)));
    }finally{setBusy('');}
    pendingFiles.current=null;
    await source.return(undefined);
  }
  async function update(action:string,move?:number){
    setError('');setBusy('Сохраняем…');setRemove(null);
    try{
      await call(action,{group,note,page,move,published:!initial.published});
      if(move===undefined){close();return;}
      const next=pages.slice();
      next.splice(index,1);
      if(move)next.splice(index+move,0,page);
      setPages(next);show(Math.max(0,Math.min(index+move,next.length-1)));
    }catch(err){setError(message(err));}finally{setBusy('');}
  }
  const exit=()=>{
    if(busy)return;
    if(camera){
      if(!dialog.current?.querySelector('.scan-camera[aria-busy=true]'))scan(false);
    }
    else if(retryPage){if(window.confirm('Закрыть конспект без подтверждения сохранения страницы?'))close();}
    else if(remove)setRemove(null);
    else if(drawing)draw(false);
    else if(draft!==null){if(draft===image.data?.text||window.confirm('Отменить правки текста?'))setDraft(null);}
    else if(!text.pending||window.confirm('Остановить распознавание? Снимки сохранены. Продолжить можно из черновика.'))close();
  };
  return <SheetProvider positions={text.positions} paused={!!text.pending||camera}><dialog className="note-reader" aria-label={title} ref={dialog} onCancel={e=>{e.preventDefault();exit();}}>
    <header><div><small>{initial.published?'Конспект группы':'Черновик · сохраняется автоматически'}</small><h2>{title}</h2></div>
      {!camera&&<button className="circle" aria-label="Закрыть конспект" disabled={!!busy} onClick={exit}><X/></button>}</header>
    {text.pending>0&&<p className="hint" aria-live="polite">Распознаём текст · осталось страниц {text.pending}</p>}
    {text.warning&&<p role="alert">{text.warning}</p>}
    {camera&&pages.length<120?<ScanCamera pending={text.pending} recognize={text.recognize} count={pages.length} save={save} close={()=>{scan(false);show(Math.max(0,pages.length-1));read(pages.length>0&&!text.pending);}}/>:<>
      {busy&&<div role="status">{busy} {busy.startsWith('Сохраняем страницу')&&<button className="btn secondary" onClick={()=>{stopped.current=true;}}>Остановить</button>}</div>}
      {error&&<p role="alert">{error}</p>}
      {retryPage?<div className="editor">
        <p>Сохранение страницы не подтверждено. Повторите отправку без повторной съёмки. {pendingFiles.current&&' Загрузка продолжится с места остановки.'}</p>
        <button className="btn accent" disabled={!!busy} onClick={async()=>{
          setBusy('Повторяем отправку…');setError('');
          try{await retryPage();show(pages.length);await continueUpload(pages.length+1);}
          catch(err){setError(message(err));}finally{setBusy('');}
        }}>Повторить отправку</button>
      </div>:drawing&&image.data?<fieldset disabled={!!busy}><FigureEditor scan={image.data} cancel={()=>draw(false)} save={async figures=>{
        setBusy('Сохраняем рисунки…');setError('');
        try{
          await call('teacher.noteFigures',{group,note,page,figures});
          await image.refetch();draw(false);
        }catch(err){setError(message(err));}finally{setBusy('');}
      }}/></fieldset>:draft!==null?<div className="editor">
        {!!discovered.length&&image.data&&<>
          <strong>Найдено рисунков — {discovered.length}. Они добавятся при сохранении.</strong>
          <IllustratedText source={{group,note,page,teacher}} figures={proposedFigures} text={draft} preview/>
          <button type="button" className="btn secondary" onClick={()=>setDiscovered([])}>{image.data.figures?.length?'Оставить прежние рисунки':'Оставить только текст'}</button>
        </>}
        <label>Текст страницы<textarea rows={10} value={draft} maxLength={30000} onChange={e=>setDraft(e.target.value)}/></label>
        <div className="actions"><button className="btn accent" disabled={!!busy} onClick={async()=>{
          setBusy('Сохраняем…');setError('');
          try{
            if(discovered.length){
              await call('teacher.noteFigures',{group,note,page,figures:proposedFigures});
              await image.refetch();setDiscovered([]);
            }
            await text.store(page,draft.trim(),true);setDraft(null);
          }
          catch(err){setError(message(err));}finally{setBusy('');}
        }}>Сохранить текст</button>
        <button className="btn secondary" disabled={!!busy} onClick={()=>setDraft(null)}>Отмена</button></div>
      </div>:remove?<div className="editor">
        <strong>{remove==='note'?'Удалить конспект со всеми страницами?':'Удалить страницу '+(index+1)+'?'}</strong>
        <div className="actions"><button className="btn secondary" onClick={()=>setRemove(null)}>Отмена</button>
          <button className="btn accent" onClick={()=>void (remove==='note'?update('teacher.noteDelete'):update('teacher.noteEdit',0))}>Да, удалить</button></div>
      </div>:<fieldset disabled={!!busy}>
        {editable&&<label className="scan-language">Язык распознавания
          <select value={text.language} disabled={!!text.pending} onChange={e=>text.setLanguage(e.target.value as typeof text.language)}>
            <option value="auto">Автоматически</option>
            <option value="rus">Русский</option>
            <option value="bel">Беларуская</option>
          </select>
        </label>}
        {editable&&pages.length<120&&<div className="actions">
          <button className="btn accent" onClick={()=>{setError('');setOriginal(false);text.warmUp();scan(true);}}><ScanLine size={19}/>Сканировать</button>
          <button className="btn secondary" onClick={()=>chooseFile(true)}><Camera size={18}/>Камера телефона</button>
          <button className="btn secondary" onClick={()=>chooseFile(false)}><FileUp size={18}/>Фото или PDF</button>
          <input ref={files} hidden type="file" multiple accept="image/*,application/pdf" aria-label="Файлы конспекта"
            onChange={e=>{const batch=Array.from(e.target.files??[]);e.target.value='';void upload(batch);}}/>
        </div>}
        {pages.length===0?<p>Снимайте по одному листу или выберите несколько файлов. До 120 страниц в конспекте.</p>:<>
          <div className="actions note-mode">
            <button className={'btn '+(reading?'accent':'secondary')} aria-pressed={reading} disabled={!!text.pending} onClick={()=>read(true)}>Весь конспект</button>
            <button className={'btn '+(!reading?'accent':'secondary')} aria-pressed={!reading} onClick={()=>read(false)}>По страницам</button>
          </div>
          {reading&&!text.pending&&!busy?<FullNote group={group} teacher={teacher} note={note} open={id=>{
            const position=pages.indexOf(id);
            if(position>=0){setOriginal(true);show(position);read(false);}
          }}/>:<>
          <div className="note-pager">
            <button className="circle" disabled={!index} aria-label="Предыдущая страница" onClick={()=>show(index-1)}><ChevronLeft/></button>
            <strong>{index+1} из {pages.length}</strong>
            <button className="circle" disabled={index>=pages.length-1} aria-label="Следующая страница" onClick={()=>show(index+1)}><ChevronRight/></button>
          </div>
          {image.data&&<section className="transcript">
            <IllustratedText key={page} source={{group,note,page,teacher}} text={image.data.text} figures={image.data.figures??[]}/>
            {editable&&!text.pending&&!image.data.figures?.length&&<p className="hint">Рисунки не выделены. В режиме «Как на бумаге» видна вся страница. Для поиска иллюстраций повторите распознавание.</p>}
            {editable&&!text.pending&&<small>Сверьте имена, даты и рисунки с оригиналом перед публикацией.</small>}
            {editable&&!text.pending&&<div className="actions">
              {missing.length>0&&<button className="btn secondary small" onClick={()=>text.enqueue(missing.map(page=>({page})))}>
                Распознать страницы ({missing.length})</button>}
              <button className="btn secondary small" onClick={async()=>{
                setError('');setDiscovered([]);setBusy('Ищу рисунки и читаю текст…');
                try{
                  const frame=await decodeScan(image.data.image);
                  const saved=image.data.figures??[];
                  const found=additionalFigures(frame,saved);
                  const result=await text.recognize(frame,[...saved,...found]);
                  if(result.text||found.length){
                    setDiscovered(found);
                    setDraft(result.text||image.data.text||'');
                  }
                  else setError('Текст не найден. Проверьте оригинал и рамки рисунков.');
                }catch(err){setError(message(err));}finally{setBusy('');}
              }}>Прочитать заново</button>
              <button className="btn secondary small" onClick={()=>draw(true)}>{image.data.figures?.length?'Настроить рисунки':'Добавить рисунок с листа'}</button>
              <button className="btn secondary small" onClick={()=>{setDiscovered([]);setDraft(image.data.text??'')}}>{image.data.text?'Исправить текст':'Ввести текст'}</button>
            </div>}
            <button type="button" className="subtle-link" aria-expanded={original} onClick={()=>setOriginal(!original)}>{original?'Скрыть оригинал':'Показать оригинал'}</button>
          </section>}
          <div className="note-paper" key={page} hidden={!!image.data&&!original}>
            {image.error?<div><p role="alert">{message(image.error)}</p><button className="btn secondary" onClick={()=>void image.refetch()}>Повторить загрузку страницы</button></div>:
              image.data?<button className={zoom?'magnify':''} aria-label={zoom?'Уменьшить страницу':'Увеличить страницу'} onClick={()=>setZoom(!zoom)}>
                <img alt={'Страница '+(index+1)} src={'data:image/jpeg;base64,'+image.data.image}/>
              </button>:<p>Загрузка…</p>}
          </div>
          {editable&&<div className="actions">
            <button className="btn secondary small" disabled={!index} onClick={()=>void update('teacher.noteEdit',-1)}>← Раньше</button>
            <button className="btn secondary small" disabled={index===pages.length-1} onClick={()=>void update('teacher.noteEdit',1)}>Позже →</button>
            <button className="btn secondary small" disabled={!!text.pending} onClick={()=>setRemove('page')}>Удалить страницу</button>
          </div>}
          </>}
        </>}
        {teacher&&<div className="actions">
          <button className="btn accent" disabled={!pages.length||!!text.pending} onClick={()=>void update('teacher.notePublish')}>{editable?'Опубликовать для группы':'Вернуть в черновики'}</button>
          <button className="btn secondary small" disabled={!!text.pending} onClick={()=>setRemove('note')}>Удалить конспект</button>
        </div>}
      </fieldset>}
    </>}
  </dialog></SheetProvider>;
}

function FullNote({group,teacher,note,open}:Props&{note:string;open:(id:string)=>void}){
  const content=useQuery({queryKey:['note-read',group,note,teacher],gcTime:0,staleTime:0,
    queryFn:({signal})=>call<{id:string;text:string|null;figures:Figure[]}[]>(teacher?'teacher.noteRead':'student.noteRead',{group,note},signal)});
  if(content.error)return <button className="btn secondary" onClick={()=>void content.refetch()}>Загрузить текст ещё раз</button>;
  if(!content.data)return <p>Открываем конспект…</p>;
  return <article className="full-note transcript">
    {content.data.map(({id,text,figures},i)=><section key={id}>
      <button className="subtle-link" onClick={()=>open(id)}>Страница {i+1} · Оригинал{teacher?' и текст':''}</button>
      <IllustratedText source={{group,note,page:id,teacher}} text={text} figures={figures??[]}/>
    </section>)}
  </article>;
}
