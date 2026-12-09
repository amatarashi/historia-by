import { useState } from 'react';
import { useMutation,useQueryClient } from '@tanstack/react-query';
import { Monitor, Moon, Sun, UserRound } from 'lucide-react';
import { type Session,type Settings,type Theme,call,roleLabel } from './api';
import { Notice } from './App';

export default function Profile({session,theme,applyTheme,deleted}:{session?:Session;theme:Theme;
  applyTheme:(v:Theme)=>void;deleted:()=>void}) {
  const [confirm,setConfirm]=useState(false),cache=useQueryClient();
  const save=useMutation({mutationFn:(input:Partial<Settings>)=>call<Settings>('settings',input),
    onSuccess:()=>void cache.invalidateQueries({queryKey:['session']})});
  const remove=useMutation({mutationFn:()=>call('delete'),onSuccess:deleted});
  const leave=useMutation({mutationFn:(group:string)=>call('student.leave',{group}),
    onSuccess:()=>cache.invalidateQueries({queryKey:['session']})});
  return <><h1 className="page-title">Профиль</h1>
    <div className="feature"><UserRound/><div><strong>{session?roleLabel[session.role]:'Гость'}</strong>
      <p>{session?'История тестов синхронизируется автоматически.':'Откройте приложение через Telegram, чтобы сохранить результаты.'}</p></div></div>
    {session?.telegramId&&<p className="intro">Telegram ID {session.telegramId}</p>}
    {session?.role==='TEACHER'&&<a href="#/teacher" className="btn accent">Кабинет учителя</a>}
    {!!session?.groups?.length&&<section className="section"><h2>Группы подготовки</h2>
      {session.groups.map(group=><div className="announcement" key={group.id}>
        <span>{group.grade} класс · {group.name}</span>
        <button className="btn secondary small" disabled={leave.isPending} onClick={()=>leave.mutate(group.id)}>Покинуть группу</button>
      </div>)}
      {leave.error&&<Notice error={leave.error}/>}
    </section>}
    <section className="section"><h2>Оформление</h2><div className="actions">
      {([{id:'auto',name:'Авто',Icon:Monitor},{id:'dark',name:'Тёмная',Icon:Moon},{id:'light',name:'Светлая',Icon:Sun}] as const)
        .map(({id,name,Icon})=><button key={id} disabled={save.isPending} aria-pressed={theme===id} className={'btn '+(theme===id?'accent':'secondary')}
          onClick={()=>{if(session&&!session.maintenance)save.mutate({theme:id},{onSuccess:()=>applyTheme(id)});else applyTheme(id);}}><Icon size={17}/>{name}</button>)}
    </div></section>
    {session&&!session.maintenance&&<section className="section"><h2>Уведомления</h2><label className="answer selected">
      <input type="checkbox" checked={session.settings.notices} disabled={save.isPending}
        onChange={e=>save.mutate({notices:e.target.checked})}/><span>Показывать уведомления о новых достижениях</span></label>
      {session.settings.notices&&session.notifications?.map(n=><p className="notice" key={n.id}>{n.message}</p>)}</section>}
    {save.error&&<Notice error={save.error}/>}
    <section className="section" id="privacy"><h2>Конфиденциальность</h2><p className="intro">
      Для работы приложения сохраняются Telegram ID, имя и юзернейм из Telegram, время входа, настройки и результаты тестов.
      Разработчик видит список аккаунтов и время входа. При вступлении в группу её учитель видит указанное вами имя и результаты тестов,
      начатых после вступления. После выхода из группы её учитель теряет доступ к вашим результатам.
    </p>{session&&(!session.developer||session.role==='OWNER')&&<>{confirm?<div className="notice"><p>Все попытки, достижения, группы и настройки будут удалены без возможности восстановления.</p>
      <div className="actions"><button className="btn danger" onClick={()=>remove.mutate()} disabled={remove.isPending}>Удалить мои данные</button>
        <button className="btn secondary" onClick={()=>setConfirm(false)} disabled={remove.isPending}>Отмена</button></div></div>:
      <button className="btn secondary" onClick={()=>setConfirm(true)}>Удалить аккаунт</button>}</>}
      {remove.error&&<Notice error={remove.error}/>}</section>
  </>;
}
