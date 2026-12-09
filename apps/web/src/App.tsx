import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChartNoAxesColumn, Expand,
  Flame, GraduationCap, Home, Minimize, Moon, Settings2, Shuffle, Sun, Target, UserRound } from 'lucide-react';
import { type Attempt, type Book, type Paragraph, type Progress, type Session, type Theme, telegram, call,
  apiAvailable, launchData, emptyProgress, publicCatalog, setRolePreview, type RolePreview } from './api';
import icon from './assets/icon.svg';
import { ArchiveImage } from './ArchiveImage';
import VolumeContents from './VolumeContents';
import Exhibition, { volumeDesign } from './Exhibition';

const Quiz = lazy(()=>import('./Quiz'));
const Profile = lazy(()=>import('./Profile'));
const Admin = lazy(()=>import('./Admin'));
const Teacher = lazy(()=>import('./Teacher'));
const JoinClassroom = lazy(()=>import('./JoinClassroom'));
const ProgressView = lazy(()=>import('./Progress'));
const PhotoCredits = lazy(()=>import('./PhotoCredits'));
const nav = [{href:'/',label:'Главная',Icon:Home},{href:'/books',label:'Учебники',Icon:BookOpen},
  {href:'/progress',label:'Прогресс',Icon:ChartNoAxesColumn},{href:'/profile',label:'Профиль',Icon:UserRound}];
function localTheme(): Theme {
  try {
    const theme = localStorage.getItem('historia-theme');
    if (theme === 'light' || theme === 'dark') return theme;
  } catch {
    // Some WebViews restrict persistent storage.
  }
  return 'auto';
}
function rememberTheme(theme: Theme) {
  try {
    localStorage.setItem('historia-theme',theme);
  } catch {
    // The theme still works for the open session.
  }
}
const go = (path:string) => { window.location.hash=path; };
const current = () => window.location.hash.replace(/^#/,'') || '/';

function FullscreenButton() {
  const app = telegram();
  const [fullscreen, setFullscreen] = useState(Boolean(app?.isFullscreen));

  useEffect(() => {
    if (!app) return;
    const sync = () => setFullscreen(Boolean(app.isFullscreen));
    sync();
    app.onEvent('fullscreenChanged', sync);
    return () => app.offEvent('fullscreenChanged', sync);
  }, [app]);

  if (!app?.isVersionAtLeast?.('8.0') || !app.requestFullscreen || !app.exitFullscreen) return null;
  const label = fullscreen ? 'Выйти из полноэкранного режима' : 'На весь экран';
  return <button type="button" className="circle fullscreen-button" aria-label={label} title={label}
    onClick={() => app.isFullscreen ? app.exitFullscreen?.() : app.requestFullscreen?.()}>
    {fullscreen ? <Minimize size={18}/> : <Expand size={18}/>}
    <span aria-hidden="true">{fullscreen ? 'В окно' : 'На весь экран'}</span>
  </button>;
}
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
  if(book) return <VolumeContents key={book.id} book={book} progress={progress} online={online} busy={busy} start={start}/>;
  return <div className="journal-catalog">
    <header className="catalog-heading">
      <p className="eyebrow">История Беларуси и мира</p>
      <h1 className="page-title">Учебники</h1>
      <p className="intro">Четыре тома для 10 и 11 классов. Выберите эпоху, найдите параграф и проверьте себя.</p>
    </header>
    <BookCards books={books} progress={progress}/>
  </div>;
}

function Lesson({book,topic,session,busy,start}:{book:Book;topic:Paragraph;session?:Session;busy:boolean;start:(size:10|20,variant?:number)=>void}) {
  const history=session?.progress.history.filter(x=>x.targets.length===1&&x.targets[0]===topic.id) ?? [];
  const design=volumeDesign(book);
  const shortVariants=Math.min(6,Math.floor(topic.count/10));
  const longVariants=topic.count>=40?Math.min(6,Math.floor(topic.count/20)):0;
  const cannotStart=busy||!session||!!(session.active&&!session.canDiscard);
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
        {shortVariants>=2&&<section className="section"><div className="section-head"><h2>Варианты теста</h2></div>
          <div className="variant-grid">{Array.from({length:shortVariants},(_,index)=>index+1).map(n=><article key={n} className="variant">
            <h3>Вариант {n}</h3>
            <p>{n<=longVariants?'10 или 20 вопросов':'10 вопросов'}</p>
            <div className="actions"><button className="btn accent" disabled={cannotStart} onClick={()=>start(10,n)}>{n<=longVariants?'10 вопросов':'Начать'}<ArrowRight size={16}/></button>
              {n<=longVariants&&<button className="btn secondary" disabled={cannotStart} onClick={()=>start(20,n)}>20 вопросов</button>}</div>
          </article>)}</div><p className="hint">Варианты одной длины содержат разные вопросы.</p></section>}
        <section className="section"><div className="section-head"><h2>Случайная подборка</h2></div>
          <div className="actions"><button className="btn secondary" disabled={cannotStart} onClick={()=>start(10)}><Shuffle size={17}/>10 вопросов</button>
            <button className="btn secondary" disabled={cannotStart||topic.count<20} onClick={()=>start(20)}>20 вопросов</button></div>
          {topic.count<20&&<p className="hint">Полный тест станет доступен, когда в банке будет 20 вопросов.</p>}</section>
      </>}
      {history.length>0&&<section className="section"><h2>Предыдущие результаты</h2><div className="list">
        {history.map(x=><a href={'#/attempt/'+x.id} key={x.id}><span>{x.title}</span><b>{x.percent}%</b></a>)}</div></section>}
    {!session&&<p className="notice">Прохождение тестов доступно через Telegram после подключения бота.</p>}
  </>;
}

type ExitRequest = { id: string; discard: boolean; replacement?: boolean; proceed: () => void };
function ExitConfirmation({request,busy,error,onYes,onNo,onCloseApp}:{
  request:ExitRequest;busy:boolean;error:unknown;onYes:()=>void;onNo:()=>void;onCloseApp?:()=>void;
}) {
  const panel=useRef<HTMLDialogElement>(null);
  useEffect(()=>{panel.current?.showModal();},[]);
  return <dialog ref={panel} className="exit-confirmation" aria-labelledby="exit-title"
    onCancel={e=>{e.preventDefault();if(!busy)onNo();}}>
    <h2 id="exit-title">{request.replacement?'Начать другой тест?':'Вы точно хотите выйти из теста?'}</h2>
    <p>{request.discard ? 'Текущая попытка будет отменена, а ответы в ней сбросятся.'
      : 'Ваши ответы сохранятся, и вы сможете вернуться к тесту.'}</p>
    {error!=null&&<Notice error={error}/>}
    <div className="actions">
      <button type="button" className="btn secondary" autoFocus disabled={busy} onClick={onNo}>Нет</button>
      <button type="button" className="btn accent" disabled={busy} onClick={onYes}>{busy?'Выходим…':'Да'}</button>
    </div>
    {onCloseApp&&<button type="button" className="btn secondary close-app" disabled={busy} onClick={onCloseApp}>Отменить тест и закрыть приложение</button>}
  </dialog>;
}

export default function App() {
  const [route,setRoute]=useState(current),[theme,setTheme]=useState(localTheme),[light,setLight]=useState(()=>window.matchMedia('(prefers-color-scheme: light)').matches);
  const [preview,setPreview]=useState<RolePreview>(null),[deleted,setDeleted]=useState(false);
  const inviteOpened=useRef(false);
  const [hasLaunch,setHasLaunch]=useState(()=>Boolean(launchData()));
  const [exit,setExit]=useState<ExitRequest|null>(null);
  const approvedPath=useRef<string|null>(null);
  const navigate=useCallback((path:string)=>{
    approvedPath.current=path;
    setRoute(path);
    go(path);
  },[]);
  const cache=useQueryClient();
  const enabled=apiAvailable&&hasLaunch&&!deleted;
  const session=useQuery({queryKey:['session',preview],queryFn:({signal})=>call<Session>('bootstrap',{},signal),enabled});
  const books=useQuery({queryKey:['catalog',preview],queryFn:({signal})=>call<Book[]>('catalog',{},signal),
    enabled:enabled&&!!session.data&&!session.data.maintenance,staleTime:3*60_000});
  const [,screen,bookId,topicId]=route.split('/');
  const isQuiz=screen==='attempt';
  const active=session.data;
  const navigation=active?.role==='TEACHER'?[...nav,{href:'/teacher',label:'Кабинет',Icon:GraduationCap}]:nav;
  const attempt=useQuery({queryKey:['attempt',bookId],queryFn:({signal})=>call<Attempt>('attempt',{id:bookId},signal),
    enabled:isQuiz&&!!bookId&&!!active&&!active.maintenance});
  const runningId=isQuiz&&bookId&&(attempt.data ? !attempt.data.done : active?.active===bookId) ? bookId : null;
  const start=useMutation({mutationFn:(input:Record<string,unknown>)=>call<Attempt>('start',{mode:'test',size:10,...input}),
    onSuccess:a=>{
      cache.setQueryData(['attempt',a.id],a);
      cache.setQueryData<Session>(['session',preview],old=>old&&({...old,active:a.done?null:a.id}));
      void cache.invalidateQueries({queryKey:['session']});
      navigate('/attempt/'+a.id);
    }});
  const discard=useMutation({
    mutationFn:({id}:ExitRequest)=>call<{ok:true;active:string|null}>('discard',{id}),
    onSuccess:({active:id},request)=>{
      cache.setQueryData<Session>(['session',preview],old=>old&&({...old,active:id}));
      cache.removeQueries({queryKey:['attempt',request.id],exact:true});
      setExit(null);
      void cache.invalidateQueries({queryKey:['session']});
      if(request.replacement&&id) navigate('/attempt/'+id);
      else request.proceed();
    },
  });
  const ask=useCallback((request:ExitRequest)=>setExit(old=>old??request),[]);
  function requestStart(input:Record<string,unknown>) {
    if(!active?.active){start.mutate(input);return;}
    if(active.canDiscard) ask({id:active.active,discard:true,replacement:true,proceed:()=>start.mutate(input)});
    else navigate('/attempt/'+active.active);
  }
  const exitTarget=useRef('/books');
  useEffect(()=>{if(!isQuiz)exitTarget.current=route;},[isQuiz,route]);
  const requestRoute=useCallback((path:string)=>{
    if(runningId) ask({id:runningId,discard:!!active?.canDiscard,proceed:()=>navigate(path)});
    else navigate(path);
  },[runningId,active?.canDiscard,ask,navigate]);
  useEffect(()=>{
    const sync=()=>{
      const next=current();
      if(approvedPath.current===next){approvedPath.current=null;return;}
      if(next===route)return;
      if(runningId){
        window.history.replaceState(window.history.state,'','#'+route);
        requestRoute(next);
      }else setRoute(next);
    };
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[route,runningId,requestRoute]);
  useEffect(()=>{
    const init=()=>{
      const t=telegram(),launch=launchData();
      t?.ready();t?.expand();setHasLaunch(Boolean(launch));
      const param=new URLSearchParams(launch).get('start_param')??'';
      if(!inviteOpened.current&&!window.location.hash.startsWith('#/')&&/^class_[\da-f-]{36}$/i.test(param)){
        inviteOpened.current=true;
        navigate('/join/'+param.slice(6));
      }
    };
    init();window.addEventListener('load',init);
    return ()=>window.removeEventListener('load',init);
  },[navigate]);
  useEffect(()=>{
    if(!runningId)return;
    const app=hasLaunch?telegram():undefined;
    if(app?.enableClosingConfirmation&&app.disableClosingConfirmation&&app.isVersionAtLeast?.('6.2')){
      app.enableClosingConfirmation();
      return ()=>app.disableClosingConfirmation?.();
    }
    const beforeUnload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',beforeUnload);
    return ()=>window.removeEventListener('beforeunload',beforeUnload);
  },[runningId,hasLaunch]);
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: light)');
    const sync=()=>setLight((hasLaunch?telegram()?.colorScheme==='light':media.matches));
    sync();media.addEventListener('change',sync);telegram()?.onEvent('themeChanged',sync);
    return ()=>{media.removeEventListener('change',sync);telegram()?.offEvent('themeChanged',sync);};
  },[hasLaunch]);
  const resolvedTheme=theme==='auto'?(light?'light':'dark'):theme;
  useEffect(()=>{
    document.documentElement.dataset.theme=resolvedTheme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',resolvedTheme==='dark'?'#20231d':'#f6f1e7');
  },[resolvedTheme]);
  const serverTheme=session.data?.settings.theme;
  useEffect(()=>{if(serverTheme){setTheme(serverTheme);rememberTheme(serverTheme);}},[serverTheme]);
  useEffect(()=>{
    const back=telegram()?.BackButton;
    if(!back)return;
    const up=()=>requestRoute(isQuiz ? exitTarget.current : route.split('/').slice(0,-1).join('/')||'/');
    if(route==='/')back.hide();else back.show();
    back.onClick(up);return()=>back.offClick(up);
  },[route,hasLaunch,isQuiz,requestRoute]);
  const p=session.data?.progress ?? emptyProgress;
  const catalog=books.data ?? (enabled ? [] : publicCatalog);
  const book=catalog.find(b=>b.id===bookId),topic=book?.sections.flatMap(s=>s.paragraphs).find(x=>x.id===topicId);
  const applyTheme=(value:Theme)=>{setTheme(value);rememberTheme(value);};
  const togglePreview=(value:RolePreview)=>{
    setRolePreview(value);setPreview(value);
    cache.removeQueries({queryKey:['classroom']});
    navigate(value==='teacher'?'/teacher':value==='student'?'/':'/admin');
  };
  const app=hasLaunch?telegram():undefined;
  useLayoutEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[route]);
  return <><a className="skip" href="#main" onClick={e=>{e.preventDefault();const main=document.getElementById('main');main?.focus({preventScroll:true});main?.scrollIntoView();}}>К содержанию</a>
    <header className="top"><div className="top-inner"><a className="brand" href="#/" aria-label="historia., главная"><img src={icon} width="33" height="33" alt=""/><b>historia<span>.</span></b></a>
      <nav className="desktop-nav" aria-label="Разделы">{navigation.map(x=><a key={x.href} href={'#'+x.href}
        aria-current={(x.href==='/'?route==='/':route.startsWith(x.href))?'page':undefined}>{x.label}</a>)}</nav>
      <div className="top-actions">
        {preview&&<button className="btn secondary small" onClick={()=>togglePreview(null)}>Выйти из просмотра</button>}
        {active?.role==='OWNER'&&<a className="circle" href="#/admin" aria-label="Панель владельца"><Settings2 size={19}/></a>}
        {hasLaunch&&<FullscreenButton/>}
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
            <div className="page-enter">
            {screen==='books'?(topic&&book?<Lesson book={book} topic={topic} session={active} busy={start.isPending}
              start={(size,variant)=>requestStart({paragraphs:[topic.id],size,variant})}/>:books.isLoading?<Loading/>:
              <Library books={catalog} book={book} progress={p} online={!!active} busy={start.isPending} start={requestStart}/>)
            :isQuiz?(active&&bookId?<Quiz attempt={attempt} onExit={()=>requestRoute(exitTarget.current)}/>:<p className="notice">Откройте тест через Telegram.</p>)
            :screen==='progress'?<ProgressView progress={p} session={active} busy={start.isPending} practice={()=>requestStart({mode:'practice'})}/>
            :screen==='profile'?<Profile session={active} theme={theme} applyTheme={applyTheme} deleted={()=>{cache.clear();setDeleted(true);}}/>
            :screen==='teacher'?(active?.role==='TEACHER'?<Teacher preview={preview==='teacher'}/>:<p className="notice">Кабинет доступен учителю.</p>)
            :screen==='join'?(active?.role==='STUDENT'&&bookId?<JoinClassroom invite={bookId} done={()=>navigate('/profile')}/>:<p className="notice">Откройте приглашение через Telegram в режиме ученика.</p>)
            :screen==='sources'?<PhotoCredits/>
            :screen==='admin'?(active?.role==='OWNER'?<Admin preview={togglePreview}/>:<p className="notice">Панель доступна владельцу.</p>)
            :<Dashboard books={catalog} session={active} busy={start.isPending} start={()=>requestStart({})}/>}
            </div>
          </Suspense>
        </>}
    </main>
    {exit&&<ExitConfirmation request={exit} busy={discard.isPending} error={discard.error}
      onYes={()=>{if(exit.discard)discard.mutate(exit);else{setExit(null);exit.proceed();}}}
      onNo={()=>{discard.reset();setExit(null);}}
      onCloseApp={exit.discard&&runningId&&app?.close?()=>discard.mutate({...exit,proceed:()=>{
        navigate(exitTarget.current);
        app.disableClosingConfirmation?.();
        app.close?.();
      }}):undefined}/>}
    <footer><span>historia.</span><a href="#/sources">Источники изображений</a><a href="#/profile">Конфиденциальность <ArrowDownRight size={13}/></a></footer>
    {!isQuiz&&<nav className={'mobile-nav'+(active?.role==='TEACHER'?' mobile-nav-teacher':'')} aria-label="Основная навигация">{navigation.map(({href,label,Icon})=><a key={href} href={'#'+href}
      aria-current={(href==='/'?route==='/':route.startsWith(href))?'page':undefined}><Icon size={21}/>{label}</a>)}</nav>}
  </>;
}
