import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChartNoAxesColumn, Expand,
  Flame, Home, Moon, Search, Settings2, Shuffle, Sun, Target, UserRound } from 'lucide-react';
import { type Attempt, type Book, type Paragraph, type Progress, type Session, type Theme, telegram, call,
  apiAvailable, launchData, emptyProgress, publicCatalog, setStudentPreview } from './api';
import icon from './assets/icon.svg';
import { ArchiveImage } from './ArchiveImage';
import Exhibition, { volumeDesign } from './Exhibition';

const Quiz = lazy(()=>import('./Quiz'));
const Profile = lazy(()=>import('./Profile'));
const Admin = lazy(()=>import('./Admin'));
const ProgressView = lazy(()=>import('./Progress'));
const PhotoCredits = lazy(()=>import('./PhotoCredits'));
const nav = [{href:'/',label:'Главная',Icon:Home},{href:'/books',label:'Учебники',Icon:BookOpen},
  {href:'/progress',label:'Прогресс',Icon:ChartNoAxesColumn},{href:'/profile',label:'Профиль',Icon:UserRound}];
const localTheme = () => (['auto','dark','light'].includes(localStorage.getItem('historia-theme') ?? '') ?
  localStorage.getItem('historia-theme') : 'auto') as Theme;
const go = (path:string) => { window.location.hash=path; };
const current = () => window.location.hash.replace(/^#/,'') || '/';
const errorText = (error:unknown) => error instanceof Error ? error.message : 'Не удалось загрузить данные.';
function questionCount(n:number) {
  const end=n%10, lastTwo=n%100;
  const noun=lastTwo>=11&&lastTwo<=14?'вопросов':end===1?'вопрос':end>=2&&end<=4?'вопроса':'вопросов';
  return n+' '+noun;
}

export function Notice({error}:{error:unknown}) {
  return <p className="notice error" role="alert">{errorText(error)}</p>;
}
export function Loading() {
  return <div className="loading" role="status" aria-label="Загрузка"><span/><span/><span/></div>;
}
function BookCards({books,progress}:{books:Book[];progress:Progress}) {
  const [grade,setGrade]=useState<number|null>(null);
  const groups=[...new Set(books.map(book=>book.grade))].sort();
  const shown=grade===null ? books : books.filter(book=>book.grade===grade);
  return <>
    {groups.length>1&&<div className="grade-filter" role="group" aria-label="Фильтр по классу">
      {[null,...groups].map(group=><button type="button" key={group??'all'} aria-pressed={group===grade}
        onClick={()=>setGrade(group)}>{group===null?'Все классы':group+' класс'}</button>)}
    </div>}
    <div className="book-grid">{shown.map(book=>{
    const design=volumeDesign(book);
    const topicCount=book.sections.reduce((sum,s)=>sum+s.paragraphs.length,0);
    const completed=progress.topics.filter(t=>t.textbook===book.id).length;
    return <a key={book.id} className="book" data-tone={design?.tone} href={'#/books/'+book.id}>
      <div className="book-art">
        {design && <ArchiveImage file={design.cover}/>}
        <span className="book-meta">{book.grade} КЛАСС · ЧАСТЬ {book.part}</span>
      </div>
      <div className="book-copy">
        <strong>{design?.title ?? book.subtitle}</strong><span className="book-era">{book.subtitle}</span>
        <span className="book-foot">{completed ? completed+' из '+topicCount+' тем' : topicCount+' тем'} <span className="book-arrow"><ArrowUpRight size={17}/></span></span>
      </div>
    </a>;
  })}</div></>;
}

function Dashboard({books, session,start, busy}:{books:Book[];session?:Session;start:()=>void;busy:boolean}) {
  const p=session?.progress ?? emptyProgress;
  return <>
    <Exhibition books={books} attempt={session?.active}/>
    {session?.announcements.map(x=><p className="notice" key={x.id}>{x.message}</p>)}
    <section className="section"><div className="section-head"><h2>Учебники</h2>
      <a href="#/books" className="subtle-link">Все темы <ArrowUpRight size={16}/></a></div><BookCards books={books} progress={p}/></section>
    <section className="section dashboard-progress">
      <div className="section-head"><h2>Ваш прогресс</h2><a href="#/progress" className="subtle-link">Статистика <ArrowUpRight size={16}/></a></div>
      <div className="stats">
        {[[BookOpen,p.tests,'Тестов пройдено'],[Target,p.accuracy===null?'—':p.accuracy+'%','Точность ответов'],[Flame,p.streak,'Серия дней']].map(([Stat,value,label])=>{
          const Icon=Stat as typeof BookOpen;return <article key={String(label)}><span><Icon size={17}/>{String(label)}</span><strong>{String(value)}</strong></article>;
        })}
      </div>
    </section>
    {session&&books.some(b=>b.sections.some(s=>s.paragraphs.some(q=>q.count>0)))&&
      <div className="feature"><Shuffle/><div><strong>Случайный тест</strong><p>Десять вопросов из опубликованных тем.</p></div><button className="btn secondary" onClick={start} disabled={busy}>Начать<ArrowRight size={17}/></button></div>}
    {p.history.length>0&&<section className="section"><div className="section-head"><h2>Недавние тесты</h2></div>
      <div className="list">{p.history.slice(0,4).map(x=><a href={'#/attempt/'+x.id} key={x.id}><span>{x.title}</span><b>{x.percent}%</b></a>)}</div></section>}
  </>;
}

function Library({books,book,progress,online,busy,start}:{books:Book[];book?:Book;progress:Progress;online:boolean;
  busy:boolean;start:(input:Record<string,unknown>)=>void}) {
  const [query,search]=useState('');
  const [items,setItems]=useState<string[]>([]);
  useEffect(()=>{search('');setItems([]);},[book?.id]);
  if(!book) return <><h1 className="page-title">Учебники</h1><p className="intro">История Беларуси в контексте всемирной истории</p><BookCards books={books} progress={progress}/></>;
  const match=(p:Paragraph)=>`§ ${p.number} ${p.title}`.toLowerCase().includes(query.trim().toLowerCase());
  const sections=book.sections.map(s=>({...s,paragraphs:s.paragraphs.filter(match)})).filter(s=>s.paragraphs.length);
  const all=book.sections.flatMap(s=>s.paragraphs);
  const count=all.filter(p=>!items.length||items.includes(p.id)).reduce((sum,p)=>sum+p.count,0);
  return <><a href="#/books" className="subtle-link"><ArrowLeft size={17}/> Все учебники</a>
    <h1 className="page-title">{book.grade} класс · Часть {book.part}</h1><p className="intro">{book.subtitle}</p>
    <label className="search"><Search size={20}/><input aria-label="Поиск параграфов" placeholder="Найти параграф" value={query} onChange={e=>search(e.target.value)}/></label>
    {book.grade===10&&book.part===2&&<details className="archive-detail">
      <summary>Карта Великого княжества Литовского, 1613 <ArrowDownRight size={18}/></summary>
      <ArchiveImage file="map-1613" alt="Карта Великого княжества Литовского Томаша Маковского"/>
      <a className="subtle-link" href="https://commons.wikimedia.org/wiki/File:Mapa_1613.jpg">Оригинал карты в полном размере <ArrowUpRight size={15}/></a>
    </details>}
    {online&&all.some(p=>p.count>0)&&<div className="feature"><Shuffle/><div><strong>Случайный тест</strong><p>{items.length ? 'Выбрано тем: '+items.length : 'Выберите параграфы или начните тест по всему учебнику.'}</p></div>
      <button className="btn secondary" disabled={busy||count<10} onClick={()=>start({book:book.id,paragraphs:items,size:10})}>10 вопросов</button>
      <button className="btn secondary" disabled={busy||count<20} onClick={()=>start({book:book.id,paragraphs:items,size:20})}>20 вопросов</button></div>}
    {sections.map(s=><section className="section" key={s.id}><div className="chapter"><p className="eyebrow">РАЗДЕЛ <strong>{s.number}</strong></p><h2>{s.title}</h2></div><div className="list">
      {s.paragraphs.map(p=>{const stat=progress.topics.find(t=>t.id===p.id);return <div className="topic-row" key={p.id}>
        {online&&p.count>0&&<input type="checkbox" aria-label={'Включить § '+p.number+' в случайный тест'} checked={items.includes(p.id)}
          onChange={e=>setItems(prev=>e.target.checked?[...prev,p.id]:prev.filter(x=>x!==p.id))}/>}
        <a href={'#/books/'+book.id+'/'+p.id}><span className="pill">§ {p.number}</span><span>{p.title}
          {stat&&<small>Лучший · {stat.best}% · Прохождений {stat.attempts}</small>}</span><ArrowUpRight size={17}/></a>
      </div>;})}</div></section>)}
    {!sections.length&&<p className="notice">Параграфы не найдены.</p>}</>;
}

function Lesson({book,topic,session,busy,start}:{book:Book;topic:Paragraph;session?:Session;busy:boolean;start:(size:10|20,variant?:1|2)=>void}) {
  const history=session?.progress.history.filter(x=>x.targets.length===1&&x.targets[0]===topic.id) ?? [];
  const design=volumeDesign(book);
  return <><a className="subtle-link" href={'#/books/'+book.id}><ArrowLeft size={17}/> {book.grade} класс · Часть {book.part}</a>
    <header className={design ? 'lesson-header illustrated' : 'lesson-header'} data-tone={design?.tone}>
      <div className="lesson-copy">
        <p className="eyebrow">§ {topic.number} · С. {topic.first_page}–{topic.last_page}</p>
        <h1 className="page-title tight">{topic.title}</h1>
        {topic.summary&&<p className="intro">{topic.summary}</p>}
      </div>
      {design && <ArchiveImage file={design.cover}/>}
    </header>
    <p className="intro lesson-count">{questionCount(topic.count)} в банке параграфа</p>
      {session?.active&&<div className="notice">У вас есть незавершённый тест. <a href={'#/attempt/'+session.active}>Продолжить <ArrowRight size={15}/></a></div>}
      {topic.count<10 ? <p className="notice">Тесты по параграфу ещё готовятся.</p> : <>
        {topic.count>=20&&<section className="section"><div className="section-head"><h2>Варианты теста</h2></div>
          <div className="variant-grid">{([1,2] as const).map(n=><article key={n} className="variant">
            <h3>Вариант {n}</h3>
            <p>{topic.count>=40?'10 или 20 вопросов':'10 вопросов'}</p>
            <div className="actions"><button className="btn accent" disabled={busy||!session||!!session.active} onClick={()=>start(10,n)}>{topic.count>=40?'10 вопросов':'Начать'}<ArrowRight size={16}/></button>
              {topic.count>=40&&<button className="btn secondary" disabled={busy||!session||!!session.active} onClick={()=>start(20,n)}>20 вопросов</button>}</div>
          </article>)}</div><p className="hint">Варианты одной длины содержат разные вопросы.</p></section>}
        <section className="section"><div className="section-head"><h2>Случайная подборка</h2></div>
          <div className="actions"><button className="btn secondary" disabled={busy||!session||!!session.active} onClick={()=>start(10)}><Shuffle size={17}/>10 вопросов</button>
            <button className="btn secondary" disabled={busy||!session||!!session.active||topic.count<20} onClick={()=>start(20)}>20 вопросов</button></div>
          {topic.count<20&&<p className="hint">Полный тест станет доступен, когда в банке будет 20 вопросов.</p>}</section>
      </>}
      {history.length>0&&<section className="section"><h2>Предыдущие результаты</h2><div className="list">
        {history.map(x=><a href={'#/attempt/'+x.id} key={x.id}><span>{x.title}</span><b>{x.percent}%</b></a>)}</div></section>}
    {!session&&<p className="notice">Прохождение тестов доступно через Telegram после подключения бота.</p>}
  </>;
}

export default function App() {
  const [route,setRoute]=useState(current),[theme,setTheme]=useState(localTheme),[light,setLight]=useState(()=>window.matchMedia('(prefers-color-scheme: light)').matches);
  const [preview,setPreview]=useState(false),[deleted,setDeleted]=useState(false);
  const [hasLaunch,setHasLaunch]=useState(()=>Boolean(launchData()));
  const cache=useQueryClient();
  const enabled=apiAvailable&&hasLaunch&&!deleted;
  const session=useQuery({queryKey:['session',preview],queryFn:({signal})=>call<Session>('bootstrap',{},signal),enabled});
  const books=useQuery({queryKey:['catalog',preview],queryFn:({signal})=>call<Book[]>('catalog',{},signal),
    enabled:enabled&&!!session.data&&!session.data.maintenance,staleTime:3*60_000});
  const start=useMutation({mutationFn:(input:Record<string,unknown>)=> call<Attempt>('start',{mode:'test',size:10,...input}),
    onSuccess:a=>{cache.setQueryData(['attempt',a.id],a);void cache.invalidateQueries({queryKey:['session']});go('/attempt/'+a.id);}});
  useEffect(()=>{
    const sync=()=>{setRoute(current());window.scrollTo(0,0);};
    const init=()=>{const t=telegram();t?.ready();t?.expand();setHasLaunch(Boolean(launchData()));};
    init();window.addEventListener('load',init);window.addEventListener('hashchange',sync);
    return ()=>{window.removeEventListener('hashchange',sync);window.removeEventListener('load',init);};
  },[]);
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: light)');
    const sync=()=>setLight((hasLaunch?telegram()?.colorScheme==='light':media.matches));
    sync();media.addEventListener('change',sync);telegram()?.onEvent('themeChanged',sync);
    return ()=>{media.removeEventListener('change',sync);telegram()?.offEvent('themeChanged',sync);};
  },[hasLaunch]);
  const resolvedTheme=theme==='auto'?(light?'light':'dark'):theme;
  useEffect(()=>{
    document.documentElement.dataset.theme=resolvedTheme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',resolvedTheme==='dark'?'#101114':'#F4F4F5');
  },[resolvedTheme]);
  const serverTheme=session.data?.settings.theme;
  useEffect(()=>{if(serverTheme){setTheme(serverTheme);localStorage.setItem('historia-theme',serverTheme);}},[serverTheme]);
  useEffect(()=>{
    const back=telegram()?.BackButton;
    if(!back)return;
    const up=()=>go(route.split('/').slice(0,-1).join('/')||'/');
    if(route==='/')back.hide();else back.show();
    back.onClick(up);return()=>back.offClick(up);
  },[route,hasLaunch]);
  const p=session.data?.progress ?? emptyProgress;
  const catalog=books.data ?? (enabled ? [] : publicCatalog);
  const [,screen,bookId,topicId]=route.split('/');
  const book=catalog.find(b=>b.id===bookId),topic=book?.sections.flatMap(s=>s.paragraphs).find(x=>x.id===topicId);
  const active=session.data;
  const applyTheme=(value:Theme)=>{setTheme(value);localStorage.setItem('historia-theme',value);};
  const togglePreview=(value:boolean)=>{setStudentPreview(value);setPreview(value);go('/');};
  const isQuiz=screen==='attempt';
  return <><a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById('main')?.focus();}}>К содержанию</a>
    <header className="top"><div className="top-inner"><a className="brand" href="#/" aria-label="historia., главная"><img src={icon} width="33" height="33" alt=""/><b>historia<span>.</span></b></a>
      <nav className="desktop-nav" aria-label="Разделы">{nav.map(x=><a key={x.href} href={'#'+x.href}
        aria-current={(x.href==='/'?route==='/':route.startsWith(x.href))?'page':undefined}>{x.label}</a>)}</nav>
      <div className="top-actions">
        {preview&&<button className="btn secondary small" onClick={()=>togglePreview(false)}>Выйти из просмотра</button>}
        {active?.role==='OWNER'&&<a className="circle" href="#/admin" aria-label="Панель владельца"><Settings2 size={19}/></a>}
        {hasLaunch&&telegram()?.isVersionAtLeast?.('8.0')&&<button className="circle" aria-label="На весь экран" onClick={()=>telegram()?.requestFullscreen?.()}><Expand size={18}/></button>}
        <button className="circle" onClick={()=>applyTheme(resolvedTheme==='dark'?'light':'dark')} aria-label="Переключить тему">{resolvedTheme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button>
      </div>
    </div></header>
    <main id="main" className={isQuiz?'content quiz-shell':'content'} tabIndex={-1}>
      {deleted?<div className="notice">Данные удалены. Чтобы создать новый профиль, закройте и снова откройте приложение.</div>
      :session.isLoading?<Loading/>
      :active?.maintenance?<><h1 className="page-title">Технические работы</h1><p className="notice">Попробуйте зайти немного позже.</p>{screen==='profile'&&<Suspense fallback={<Loading/>}><Profile session={active} theme={theme} applyTheme={applyTheme} deleted={()=>setDeleted(true)}/></Suspense>}</>
      :<><div className="messages">{session.error&&<><Notice error={session.error}/><button className="btn secondary" onClick={()=>void session.refetch()}>Повторить</button></>}
        {books.error&&<><Notice error={books.error}/><button className="btn secondary" onClick={()=>void books.refetch()}>Обновить учебники</button></>}
        {start.error&&<Notice error={start.error}/>}
        {!enabled&&!isQuiz&&<div className="standalone"><span/> Каталог учебников · {apiAvailable?'Откройте через Telegram для прохождения':'Подключение Telegram готовится'}</div>}</div>
          <Suspense key={route} fallback={<Loading/>}>
            {screen==='books'?(topic&&book?<Lesson book={book} topic={topic} session={active} busy={start.isPending}
              start={(size,variant)=>start.mutate({paragraphs:[topic.id],size,variant})}/>:books.isLoading?<Loading/>:
              <Library books={catalog} book={book} progress={p} online={!!active} busy={start.isPending} start={input=>start.mutate(input)}/>)
            :isQuiz?(active&&bookId?<Quiz id={bookId}/>:<p className="notice">Откройте тест через Telegram.</p>)
            :screen==='progress'?<ProgressView progress={p} session={active} busy={start.isPending} practice={()=>start.mutate({mode:'practice'})}/>
            :screen==='profile'?<Profile session={active} theme={theme} applyTheme={applyTheme} deleted={()=>{cache.clear();setDeleted(true);}}/>
            :screen==='sources'?<PhotoCredits/>
            :screen==='admin'?(active?.role==='OWNER'?<Admin preview={()=>togglePreview(true)}/>:<p className="notice">Панель доступна владельцу.</p>)
            :<Dashboard books={catalog} session={active} busy={start.isPending} start={()=>start.mutate({})}/>}
          </Suspense>
        </>}
    </main>
    <footer><span>historia.</span><a href="#/sources">Источники изображений</a><a href="#/profile">Конфиденциальность <ArrowDownRight size={13}/></a></footer>
    {!isQuiz&&<nav className="mobile-nav" aria-label="Основная навигация">{nav.map(({href,label,Icon})=><a key={href} href={'#'+href}
      aria-current={(href==='/'?route==='/':route.startsWith(href))?'page':undefined}><Icon size={21}/>{label}</a>)}</nav>}
  </>;
}
