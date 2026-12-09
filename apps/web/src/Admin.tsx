import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Archive, Database, Eye, FileJson, Plus } from 'lucide-react';
import { type Book, type RolePreview, call } from './api';
import { Notice,Loading } from './App';
import People from './People';

type Entry = Record<string,unknown> & {id:string;paragraph:string;status:string;prompt:string};
type Config = {catalog:Book[];users:number;attempts:number;questions:number;settings:{scale:number[];maintenance:boolean};
  announcements:{id:number;message:string;visible:boolean}[];logs:{id:number;action:string;detail:unknown;created_at:string}[]};
const statuses={draft:'Черновик',review:'Требует проверки',verified:'Проверен',published:'Опубликован',archived:'Архивирован'};
const tabs={overview:'Обзор',people:'Пользователи',content:'Учебники и темы',questions:'Вопросы',imports:'Импорт',announcements:'Объявления',settings:'Настройки',logs:'Журнал'};
const emptyQuestion={id:'',paragraph:'',status:'draft',kind:'single',difficulty:'standard',prompt:'',explanation:'',
  correct:'a',options:[{id:'a',label:''},{id:'b',label:''},{id:'c',label:''},{id:'d',label:''}],pages:[]};

export default function Admin({preview}:{preview:(role:RolePreview)=>void}) {
  const [tab,setTab]=useState<keyof typeof tabs>('overview'),[search,setSearch]=useState(''),[status,setStatus]=useState('');
  const [paragraph,setParagraph]=useState(''),[offset,setOffset]=useState(0),[chosen,setChosen]=useState<string[]>([]);
  const [text,setText]=useState(''),[notice,setNotice]=useState(''),[bulk,setBulk]=useState('review');
  const [edit,setEdit]=useState<'questions'|'content'|null>(null);
  const cache=useQueryClient();
  const overview=useQuery({queryKey:['admin'],queryFn:()=>call<Config>('admin.overview')});
  const entries=useQuery({queryKey:['questions',search,status,paragraph,offset],enabled:tab==='questions',
    queryFn:()=>call<Entry[]>('admin.questions',{search,status:status||undefined,paragraph:paragraph||undefined,offset})});
  const mutate=useMutation({mutationFn:({action,input}:{action:string;input:Record<string,unknown>})=>call(action,input),
    onMutate:()=>setNotice(''),onSuccess:()=>{setNotice('Изменения сохранены.');setEdit(null);setChosen([]);
      for(const key of ['admin','questions','catalog','session'])void cache.invalidateQueries({queryKey:[key]});}});
  const execute=(action:string,input:Record<string,unknown>)=>mutate.mutate({action,input});
  const switchTab=(next:keyof typeof tabs)=>{setTab(next);setEdit(null);setNotice('');mutate.reset();};
  function document(kind:'questions'|'content',value:unknown) {setEdit(kind);setText(JSON.stringify(value,null,2));mutate.reset();}
  function save() {
    try {
      const parsed=JSON.parse(text);
      if(edit==='content')execute('admin.content',parsed);
      else execute('admin.import',{questions:Array.isArray(parsed)?parsed:[parsed]});
    } catch {setNotice('Проверьте синтаксис JSON.');}
  }
  if(overview.isLoading)return <Loading/>;
  if(!overview.data)return <Notice error={overview.error}/>;
  const data=overview.data;
  const paragraphs=data.catalog.flatMap(b=>b.sections.flatMap(s=>s.paragraphs.map(p=>({p,label:`${b.grade}.${b.part} · § ${p.number} ${p.title}` }))));
  return <><div className="section-head"><h1 className="page-title">Панель владельца</h1>
    <div className="actions"><button className="btn secondary" onClick={()=>preview('teacher')}><Eye size={18}/> Вид учителя</button>
    <button className="btn secondary" onClick={()=>preview('student')}><Eye size={18}/> Вид ученика</button></div></div>
    <nav className="tabs" aria-label="Управление">{Object.entries(tabs).map(([k,label])=><button key={k} aria-pressed={tab===k}
      className={'btn small '+(tab===k?'accent':'secondary')} onClick={()=>switchTab(k as keyof typeof tabs)}>{label}</button>)}</nav>
    {mutate.error&&<Notice error={mutate.error}/>}
    {notice&&<p className="notice" role="status">{notice}</p>}
    {tab==='people'&&<People/>}
    {tab==='overview'&&<div className="stats">
      <article><span>Пользователи</span><strong>{data.users}</strong></article>
      <article><span>Завершённые попытки</span><strong>{data.attempts}</strong></article>
      <article><span>Вопросы</span><strong>{data.questions}</strong></article></div>}
    {tab==='content'&&<><div className="actions">
      <button className="btn secondary" onClick={()=>document('content',{kind:'textbook',id:'',title:'',grade:10,part:1,year:2024,subtitle:'',published:false})}><Plus size={16}/> Учебник</button>
      <button className="btn secondary" onClick={()=>document('content',{kind:'section',id:'',textbook:'',number:'',title:'',position:0})}><Plus size={16}/> Раздел</button>
      <button className="btn secondary" onClick={()=>document('content',{kind:'paragraph',id:'',section:'',number:'',title:'',position:0,first_page:1,last_page:1,summary:'',published:false})}><Plus size={16}/> Параграф</button>
    </div><div className="review-list">{data.catalog.map(b=><details key={b.id}><summary><Database size={16}/>{b.grade} класс · Часть {b.part}</summary>
      <div><button className="btn secondary small" onClick={()=>document('content',{...b,kind:'textbook',sections:undefined})}>Редактировать учебник</button>
        {b.sections.map(s=><details key={s.id}><summary>{s.number}. {s.title}</summary><div>
          <button className="btn secondary small" onClick={()=>document('content',{...s,kind:'section',paragraphs:undefined})}>Редактировать раздел</button>
          <div className="list">{s.paragraphs.map(p=><button key={p.id} onClick={()=>document('content',{...p,kind:'paragraph',count:undefined})}>§ {p.number} · {p.title}</button>)}</div>
        </div></details>)}</div></details>)}</div></>}
    {tab==='questions'&&<><div className="filters">
      <input aria-label="Поиск вопросов" value={search} onChange={e=>{setSearch(e.target.value);setOffset(0);setChosen([]);}} placeholder="Найти вопрос"/>
      <select aria-label="Статус" value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);setChosen([]);}}><option value="">Все статусы</option>
        {Object.entries(statuses).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
      <select aria-label="Параграф" value={paragraph} onChange={e=>{setParagraph(e.target.value);setOffset(0);setChosen([]);}}><option value="">Все параграфы</option>
        {paragraphs.map(({p,label})=><option key={p.id} value={p.id}>{label}</option>)}</select>
      <button className="btn secondary" onClick={()=>document('questions',{...emptyQuestion,paragraph})}><Plus size={17}/> Вопрос</button></div>
      {entries.error&&<Notice error={entries.error}/>}
      {entries.isLoading&&<Loading/>}
      {chosen.length>0&&<div className="actions"><select value={bulk} aria-label="Новый статус" onChange={e=>setBulk(e.target.value)}>
        {Object.entries(statuses).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
        <button className="btn accent" disabled={mutate.isPending} onClick={()=>execute('admin.status',{ids:chosen,status:bulk})}>Применить к {chosen.length}</button>
        <button className="btn secondary" disabled={mutate.isPending} onClick={()=>execute('admin.status',{ids:chosen,status:'archived'})}><Archive size={16}/> Архивировать</button></div>}
      <div className="list">{entries.data?.map(entry=><div className="topic-row" key={entry.id}>
        <input aria-label={'Выбрать '+entry.prompt} type="checkbox" checked={chosen.includes(entry.id)}
          onChange={e=>setChosen(x=>e.target.checked?[...x,entry.id]:x.filter(id=>id!==entry.id))}/>
        <button onClick={()=>document('questions',entry)}><span>{entry.prompt}<small>{statuses[entry.status as keyof typeof statuses]} · {entry.paragraph}</small></span></button>
      </div>)}</div>
      {entries.data?.length===0&&<p className="notice">Вопросы не найдены.</p>}
      <div className="actions"><button className="btn secondary small" disabled={offset===0} onClick={()=>{setOffset(x=>x-50);setChosen([]);}}>Назад</button>
        <button className="btn secondary small" disabled={(entries.data?.length??0)<50} onClick={()=>{setOffset(x=>x+50);setChosen([]);}}>Дальше</button></div></>}
    {tab==='imports'&&<><p className="intro">Загрузите JSON с массивом до 100 вопросов. Изменения применяются одной транзакцией.</p>
      <label className="btn secondary"><FileJson size={17}/> Открыть JSON<input type="file" accept=".json,application/json"
        className="visually-hidden" onChange={e=>{const f=e.target.files?.[0];if(f)void f.text().then(value=>{setText(value);setEdit('questions');}).catch(()=>setNotice('Не удалось открыть файл.'));
          e.target.value='';}}/></label><button className="btn secondary" onClick={()=>document('questions',[])}>Вставить JSON</button></>}
    {edit&&<div className="editor"><h2>{edit==='content'?'Редактор каталога':'Редактор банка'}</h2><textarea value={text} onChange={e=>setText(e.target.value)} aria-label="Данные JSON" rows={14}/>
      <div className="actions"><button className="btn accent" disabled={mutate.isPending} onClick={save}>Сохранить</button>
        <button className="btn secondary" onClick={()=>setEdit(null)}>Закрыть</button></div></div>}
    {tab==='announcements'&&<><form className="filters" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);execute('admin.announcement',{message:f.get('message'),visible:true});}}>
      <input name="message" aria-label="Текст объявления" required maxLength={500}/><button className="btn accent" disabled={mutate.isPending}>Опубликовать</button></form>
      <div className="list">{data.announcements.map(a=><div className="announcement" key={a.id}><span>{a.message}</span>
        <button className="btn secondary small" disabled={mutate.isPending} onClick={()=>execute('admin.announcement',{id:a.id,visible:!a.visible})}>{a.visible?'Скрыть':'Показать'}</button></div>)}</div></>}
    {tab==='settings'&&<form key={JSON.stringify(data.settings)} className="editor" onSubmit={e=>{e.preventDefault();
      const f=new FormData(e.currentTarget);execute('admin.settings',{maintenance:f.has('maintenance'),scale:String(f.get('scale')).split(',').map(Number)});}}>
      <label className="answer"><input name="maintenance" type="checkbox" defaultChecked={data.settings.maintenance}/> Режим технических работ</label>
      <label>Минимальный процент для каждой оценки от 1 до 10<input name="scale" defaultValue={data.settings.scale.join(', ')} required/></label>
      <button className="btn accent" disabled={mutate.isPending}>Сохранить</button></form>}
    {tab==='logs'&&<div className="review-list">{data.logs.map(l=><details key={l.id}><summary>{l.action} · {new Date(l.created_at).toLocaleString('ru-BY')}</summary>
      <pre>{JSON.stringify(l.detail,null,2)}</pre></details>)}{data.logs.length===0&&<p className="notice">Записей пока нет.</p>}</div>}
  </>;
}
