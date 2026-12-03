import { useState } from 'react';
import { useMutation,useQueryClient } from '@tanstack/react-query';
import { Monitor, Moon, Sun, UserRound } from 'lucide-react';
import { type Session,type Settings,type Theme,call } from './api';
import { Notice } from './App';

export default function Profile({session,theme,applyTheme,deleted}:{session?:Session;theme:Theme;
  applyTheme:(v:Theme)=>void;deleted:()=>void}) {
  const [confirm,setConfirm]=useState(false),cache=useQueryClient();
  const save=useMutation({mutationFn:(input:Partial<Settings>)=>call<Settings>('settings',input),
    onSuccess:()=>void cache.invalidateQueries({queryKey:['session']})});
  const remove=useMutation({mutationFn:()=>call('delete'),onSuccess:deleted});
  return <><h1 className="page-title">Профиль</h1>
    <div className="feature"><UserRound/><div><strong>{session?'Ваш профиль Telegram':'Гость'}</strong>
      <p>{session?'История тестов синхронизируется автоматически.':'Откройте приложение через Telegram, чтобы сохранить результаты.'}</p></div></div>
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
      Для синхронизации используются числовой идентификатор Telegram, настройки, ответы и результаты тестов. Результаты видны только в вашем профиле.
      Имя, телефон, электронная почта и данные школы не сохраняются. Общая статистика доступна владельцу в обезличенном виде.
    </p>{session&&<>{confirm?<div className="notice"><p>Все попытки, достижения и настройки будут удалены без возможности восстановления.</p>
      <div className="actions"><button className="btn danger" onClick={()=>remove.mutate()} disabled={remove.isPending}>Удалить мои данные</button>
        <button className="btn secondary" onClick={()=>setConfirm(false)} disabled={remove.isPending}>Отмена</button></div></div>:
      <button className="btn secondary" onClick={()=>setConfirm(true)}>Удалить аккаунт</button>}</>}
      {remove.error&&<Notice error={remove.error}/>}</section>
  </>;
}
