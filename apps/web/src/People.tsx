import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from './api';
import { Loading, Notice } from './App';

type Person = {id:string;username:string|null;display_name:string|null;teacher:boolean;developer:boolean;
  created_at:string;last_seen_at:string|null};

export default function People(){
  const [search,setSearch]=useState(''),[offset,setOffset]=useState(0);
  const cache=useQueryClient();
  const people=useQuery({queryKey:['people',search,offset],
    queryFn:({signal})=>call<Person[]>('admin.people',{search,offset},signal)});
  const change=useMutation({mutationFn:({id,teacher}:Person)=>call('admin.teacher',{id,enabled:!teacher}),
    onSuccess:()=>cache.invalidateQueries({queryKey:['people']})});
  return <>
    <form className="filters" onSubmit={event=>{
      event.preventDefault();
      setSearch(String(new FormData(event.currentTarget).get('search')).trim());
      setOffset(0);change.reset();
    }}>
      <input name="search" aria-label="Поиск пользователей" placeholder="Имя, @username или Telegram ID" maxLength={120}/>
      <button className="btn accent">Найти</button>
    </form>
    {people.error&&<Notice error={people.error}/>}
    {change.error&&<Notice error={change.error}/>}
    {people.isLoading&&<Loading/>}
    {people.data?.length===0&&<p className="notice">Пользователи не найдены. Попросите учителя сначала открыть Historia BY.</p>}
    <div className="review-list">{people.data?.map(person=><details key={person.id}>
      <summary>{person.display_name||person.username||'Telegram ID '+person.id}
        {' · '}{person.developer?'Разработчик':person.teacher?'Учитель':'Ученик'}</summary>
      <div>
        <p>{person.username?'@'+person.username+' · ':''}Telegram ID {person.id}</p>
        <p>Профиль создан {new Date(person.created_at).toLocaleString('ru-BY')}</p>
        <p>{person.last_seen_at?'Последний вход '+new Date(person.last_seen_at).toLocaleString('ru-BY'):'Дата входа ещё не зафиксирована.'}</p>
        {!person.developer&&<button type="button" className="btn secondary" disabled={change.isPending}
          onClick={()=>change.mutate(person)}>{person.teacher?'Отозвать роль учителя':'Назначить учителем'}</button>}
      </div>
    </details>)}</div>
    <div className="actions">
      {offset>0&&<button className="btn secondary small" onClick={()=>setOffset(x=>x-50)}>Назад</button>}
      {people.data?.length===50&&<button className="btn secondary small" onClick={()=>setOffset(x=>x+50)}>Дальше</button>}
    </div>
  </>;
}
