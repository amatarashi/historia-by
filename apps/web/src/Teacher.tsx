import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, GraduationCap, Plus, Send } from 'lucide-react';
import { call, telegram, type Attempt, type History } from './api';
import { Loading, Notice } from './App';

type Group={id:string;grade:10|11;invite:string};
type Student={id:string;name:string;tests:number};
type Score=Omit<History,'targets'>;

function Review({group,id}:{group:string;id:string}){
  const review=useQuery({queryKey:['classroom','review',group,id],
    queryFn:({signal})=>call<Attempt>('teacher.review',{group,id},signal)});
  if(review.isLoading)return <Loading/>;
  if(review.error)return <Notice error={review.error}/>;
  if(!review.data?.done)return null;
  const mistakes=review.data.result.review.filter(question=>!question.accurate);
  return mistakes.length?<ol>{mistakes.map(question=><li key={question.position}>
    <strong>{question.prompt}</strong><p>{question.explanation}</p>
    <small>{question.book} · § {question.paragraph} · с. {question.pages.join(', ')}</small>
  </li>)}</ol>:<p>Все ответы верны.</p>;
}

function StudentResults({group,student}:{group:string;student:string}){
  const [offset,setOffset]=useState(0),[expanded,setExpanded]=useState<string|null>(null);
  const results=useQuery({queryKey:['classroom','results',group,student,offset],
    queryFn:({signal})=>call<Score[]>('teacher.results',{group,student,offset},signal)});
  return <>
    {results.isLoading&&<Loading/>}
    {results.error&&<Notice error={results.error}/>}
    {results.data?.length===0&&<p>Завершённых тестов пока нет.</p>}
    <div className="list">{results.data?.map(score=><div key={score.id} className="classroom-score">
      <button className="btn secondary" aria-expanded={expanded===score.id}
        onClick={()=>setExpanded(id=>id===score.id?null:score.id)}>
        {score.title} · {score.correct} из {score.total} ({score.percent}%)
      </button>
      <small>{new Date(score.finished_at).toLocaleString('ru-BY')}</small>
      {expanded===score.id&&<Review group={group} id={score.id}/>}
    </div>)}</div>
    <div className="actions">
      {offset>0&&<button className="btn secondary small" onClick={()=>setOffset(x=>x-30)}>Назад</button>}
      {results.data?.length===30&&<button className="btn secondary small" onClick={()=>setOffset(x=>x+30)}>Дальше</button>}
    </div>
  </>;
}

function Roster({group}:{group:Group}){
  const [selected,setSelected]=useState<Student|null>(null),[feedback,setFeedback]=useState('');
  const cache=useQueryClient();
  const roster=useQuery({queryKey:['classroom','roster',group.id],
    queryFn:({signal})=>call<Student[]>('teacher.roster',{group:group.id},signal)});
  const update=useMutation({mutationFn:({action,student}:{action:string;student?:string})=>call(action,{group:group.id,student}),
    onSuccess:async(_,variables)=>{
      if(variables.student){
        setSelected(null);cache.removeQueries({queryKey:['classroom','results',group.id,variables.student]});
      }
      await cache.invalidateQueries({queryKey:['classroom']});
    }});
  const link='https://t.me/HistoriaBYBot?startapp=class_'+group.invite;
  const share=new URL('https://t.me/share/url');
  share.searchParams.set('url',link);
  share.searchParams.set('text',`Приглашение в группу «${group.grade} класс» для подготовки по истории в Historia BY.`);
  return <section className="section classroom">
    <h2>{group.grade} класс</h2>
    <div className="editor">
      <label>Ссылка для учеников<input value={link} readOnly onFocus={event=>event.target.select()}/></label>
      <div className="actions">
        <a className="btn accent" href={share.href} target="_blank" rel="noopener noreferrer" onClick={event=>{
          const app=telegram();
          if(app?.initData&&app.openTelegramLink){app.openTelegramLink(share.href);event.preventDefault();}
        }}><Send size={17}/> Поделиться в Telegram</a>
        <button className="btn secondary" onClick={async()=>{
          try{await navigator.clipboard.writeText(link);setFeedback('Ссылка скопирована.');}
          catch{setFeedback('Выделите ссылку и скопируйте её вручную.');}
        }}><Copy size={17}/> Скопировать ссылку</button>
        <button className="btn secondary" disabled={update.isPending} onClick={()=>{
          setFeedback('');update.mutate({action:'teacher.rotate'});
        }}>Заменить ссылку</button>
      </div>
      {feedback&&<p role="status">{feedback}</p>}
    </div>
    <div className="section-head"><h2>Ученики</h2><button className="btn secondary small" onClick={()=>{
      void cache.invalidateQueries({queryKey:['classroom']});
    }}>Обновить результаты</button></div>
    {roster.isLoading&&<Loading/>}
    {roster.error&&<Notice error={roster.error}/>}
    {update.error&&<Notice error={update.error}/>}
    {roster.data?.length===0&&<p className="notice">В группе пока никого нет. Поделитесь ссылкой с учениками.</p>}
    <div className="list">{roster.data?.map(student=><button key={student.id} type="button"
      aria-pressed={selected?.id===student.id} onClick={()=>setSelected(student)}>
      {student.name} · Пройдено тестов: {student.tests}
    </button>)}</div>
    {selected&&<div className="editor">
      <div className="section-head"><h3>{selected.name}</h3>
        <button className="btn secondary small" disabled={update.isPending}
          onClick={()=>update.mutate({action:'teacher.remove',student:selected.id})}>Убрать из группы</button></div>
      <StudentResults key={selected.id} group={group.id} student={selected.id}/>
    </div>}
  </section>;
}

export default function Teacher({preview}:{preview:boolean}){
  const cache=useQueryClient(),[chosen,setChosen]=useState<string|null>(null);
  const groups=useQuery({queryKey:['classroom','groups'],
    queryFn:({signal})=>call<Group[]>('teacher.groups',{},signal)});
  const create=useMutation({mutationFn:(grade:number)=>call('teacher.create',{grade}),
    onSuccess:()=>cache.invalidateQueries({queryKey:['classroom','groups']})});
  const group=groups.data?.find(item=>item.id===chosen)??groups.data?.[0];
  const availableGrades=[10,11].filter(grade=>!groups.data?.some(item=>item.grade===grade));
  return <>
    <h1 className="page-title">Кабинет учителя</h1>
    <p className="intro">Пригласите учеников в группу и смотрите результаты их подготовки.</p>
    {preview&&<p className="notice">Режим учителя. Здесь отображаются группы, созданные с вашего аккаунта.</p>}
    {groups.isLoading&&<Loading/>}
    {groups.error&&<Notice error={groups.error}/>}
    {create.error&&<Notice error={create.error}/>}
    {groups.data&&<div className="actions" aria-label="Группы подготовки">
      {groups.data.map(item=><button key={item.id} className={'btn '+(group?.id===item.id?'accent':'secondary')}
        aria-pressed={group?.id===item.id} onClick={()=>setChosen(item.id)}><GraduationCap size={18}/>{item.grade} класс</button>)}
      {availableGrades.map(grade=><button key={grade}
        className="btn secondary" disabled={create.isPending} onClick={()=>create.mutate(grade)}><Plus size={16}/> Создать группу «{grade} класс»</button>)}
    </div>}
    {group&&<Roster key={group.id} group={group}/>}
  </>;
}
