import { useState } from 'react';
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Clock3, Download, Share2, X } from 'lucide-react';
import { type Answer, type Attempt, type Question, type Review, call, telegram } from './api';
import { Notice, Loading } from './App';

function answerLabel(q:Review,value:Answer) {
  const label=(id:string)=>q.options.find(o=>o.id===id)?.label ?? id;
  return Array.isArray(value)?value.map(label).join(q.kind==='order'?' → ':', '):
    typeof value==='string'?label(value):Object.entries(value).map(([a,b])=>label(a)+' — '+label(b)).join(' · ');
}

function Results({attempt}:{attempt:Extract<Attempt,{done:true}>}) {
  const r=attempt.result;
  const [notice,setNotice]=useState('');
  async function share() {
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=720;
    const c=canvas.getContext('2d');
    if(!c)return;
    c.fillStyle='#20231d';c.fillRect(0,0,1080,720);
    c.fillStyle='#a34a34';c.fillRect(76,72,48,48);
    c.fillStyle='#FFFFFF';c.font='bold 35px system-ui';c.fillText('H',86,109);
    c.font='bold 54px system-ui';c.fillText('historia.',144,119);
    c.fillStyle='#ffbf9b';
    c.font='bold 180px system-ui';c.fillText(r.percent+'%',67,360);
    c.fillStyle='#f4f4f5';c.font='36px system-ui';c.fillText(r.correct+' из '+r.total+' правильных ответов',76,426);
    c.font='29px system-ui';let line='',y=505;
    for(const word of attempt.title.split(' ')) {
      if(c.measureText(line+' '+word).width>900){c.fillText(line,76,y);y+=43;line=word;}else line=(line+' '+word).trim();
    }
    c.fillText(line,76,y);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve));
    if(!blob){setNotice('Не удалось создать карточку.');return;}
    const file=new File([blob],'historia-result.png',{type:'image/png'});
    try {
      if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file]});return;}
      const url=URL.createObjectURL(blob), a=document.createElement('a');
      a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
      setNotice('Карточку можно отправить в Telegram как изображение.');
    } catch (error) {if(!(error instanceof DOMException&&error.name==='AbortError'))setNotice('Не удалось поделиться карточкой.');}
  }
  function shareText() {
    const appLink='https://t.me/HistoriaBYBot?startapp';
    const message=`Мой результат в Historia BY\n${attempt.title}\nВерных ответов: ${r.correct} из ${r.total} (${r.percent}%)`;
    // Telegram clients can preserve '+' literally, so encode spaces as %20.
    const url=`https://t.me/share/url?url=${encodeURIComponent(appLink)}&text=${encodeURIComponent(message)}`;
    try {
      telegram()?.openTelegramLink(url);
    } catch {
      setNotice('Не удалось открыть меню отправки. Можно сохранить карточку результата.');
    }
  }
  return <><a href="#/progress" className="subtle-link"><ArrowLeft size={17}/> Прогресс</a>
    <p className="eyebrow eyebrow-top">{attempt.mode==='practice'?'ТРЕНИРОВКА ЗАВЕРШЕНА':'ТЕСТ ЗАВЕРШЁН'}</p><h1 className="page-title tight">{attempt.title}</h1>
    <div className="result">
      <strong>{r.percent}%</strong><div><h2>{r.correct} из {r.total} верно</h2><p>{r.total-r.correct} ошибок · <Clock3 size={15}/> {Math.floor(r.seconds/60)} мин {r.seconds%60} сек</p>
        <p>Ориентировочная оценка приложения: {r.grade}/10</p>
        {r.previous!==null&&<p>Предыдущая попытка: {r.previous}% · разница {r.percent-r.previous>0?'+':''}{r.percent-r.previous} п. п.</p>}</div>
    </div>
    <div className="actions"><button className="btn accent" onClick={()=>void share()}><Download size={17}/> Карточка результата</button>
      {telegram()?.initData&&<button className="btn secondary" onClick={shareText}><Share2 size={17}/> Поделиться в Telegram</button>}</div>
    {notice&&<p className="hint" role="status">{notice}</p>}
    <section className="section"><h2>Разбор ответов</h2><div className="review-list">
      {[...r.review].sort((a,b)=>Number(a.accurate)-Number(b.accurate)).map(q=><details key={q.position}>
        <summary>{q.accurate?<Check className="correct-icon" size={19}/>:<X className="incorrect-icon" size={19}/>}<span>{q.position}. {q.prompt}</span></summary>
        <div><p>Ваш ответ: {answerLabel(q,q.answer)}</p><p><b>Верный ответ:</b> {answerLabel(q,q.correct)}</p><p>{q.explanation}</p>
          <small>{q.book} · § {q.paragraph} · с. {q.pages.join(', ')}</small></div>
      </details>)}</div></section>
  </>;
}

function QuestionForm({attempt,onExit}:{attempt:Extract<Attempt,{done:false}>;onExit:()=>void}) {
  const {question:q,id,size}=attempt, cache=useQueryClient();
  const [single,setSingle]=useState(''),[multiple,setMultiple]=useState<string[]>([]),[order,setOrder]=useState(()=>q.options.map(x=>x.id));
  const [pairs,setPairs]=useState<Record<string,string>>({}), [orderChanged,setOrderChanged]=useState(false);
  const left=q.options.filter(x=>x.side==='left'),right=q.options.filter(x=>x.side==='right');
  const currentAnswer=q.kind==='multiple'?multiple:q.kind==='match'?pairs:q.kind==='order'?order:single;
  const ready=q.kind==='multiple'?multiple.length>0:q.kind==='match'?Object.values(pairs).filter(Boolean).length===left.length&&new Set(Object.values(pairs)).size===left.length:q.kind==='order'?orderChanged:!!single;
  const submit=useMutation({networkMode:'always',mutationFn:()=>call<Attempt>('confirm',{id,position:q.position,answer:currentAnswer}),
    onSuccess:next=>{
      cache.setQueryData(['attempt',id],next);
      if(next.done)void cache.invalidateQueries({queryKey:['session']});
      try {
        telegram()?.HapticFeedback?.impactOccurred('light');
      } catch {
        // A platform feedback error must not interrupt a saved answer.
      }
    },
  });
  const move=(index:number,delta:number)=>{
    const next=[...order];[next[index],next[index+delta]]=[next[index+delta],next[index]];setOrder(next);setOrderChanged(true);
  };
  return <><div className="quiz-exit"><button type="button" className="subtle-link" onClick={onExit}><ArrowLeft size={17}/> Выйти из теста</button>
    <button type="button" className="circle" aria-label="Закрыть тест" onClick={onExit}><X size={19}/></button></div><p className="eyebrow eyebrow-top">{attempt.title}</p>
    <div className="quiz-progress"><span>Вопрос {q.position} из {size}</span><progress max={size} value={q.position-1}/></div>
    <form onSubmit={e=>{e.preventDefault();if(ready&&!submit.isPending)submit.mutate();}}>
      <fieldset disabled={submit.isPending} className="question"><legend>{q.prompt}</legend>
        {q.kind==='multiple'&&<p className="hint">Выберите все подходящие варианты.</p>}
        {q.kind==='order'&&<><p className="hint">Переместите события от раннего к позднему.</p>
          <ol className="answer-list">{order.map((key,i)=><li className="answer arrange" key={key}><span className="pill">{i+1}</span><span>{q.options.find(x=>x.id===key)?.label}</span>
            <button type="button" className="circle" aria-label="Поднять" disabled={i===0} onClick={()=>move(i,-1)}><ArrowUp size={18}/></button>
            <button type="button" className="circle" aria-label="Опустить" disabled={i===order.length-1} onClick={()=>move(i,1)}><ArrowDown size={18}/></button>
          </li>)}</ol><button type="button" className="btn secondary small" onClick={()=>setOrderChanged(true)}>Использовать текущий порядок</button></>}
        {q.kind==='match'&&<><p className="hint">Установите соответствия один к одному.</p>
          <div className="answer-list">{left.map(o=><label className="answer match" key={o.id}><span>{o.label}</span>
            <select value={pairs[o.id]??''} onChange={e=>setPairs({...pairs,[o.id]:e.target.value})}><option value="">Выберите</option>
              {right.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label>)}</div></>}
        {q.kind!=='order'&&q.kind!=='match'&&<div className="answer-list">{q.options.map((o,i)=>{
          const checked=q.kind==='multiple'?multiple.includes(o.id):single===o.id;
          return <label className={'answer'+(checked?' selected':'')} key={o.id}>
            <input name="quiz" type={q.kind==='multiple'?'checkbox':'radio'} checked={checked} onChange={()=>{
              if(q.kind==='multiple')setMultiple(old=>checked?old.filter(x=>x!==o.id):[...old,o.id]);else setSingle(o.id);
            }}/><span aria-hidden className="pill">{'АБВГДЕЖЗИКЛМНОПРСТУФ'[i]}</span><span>{o.label}</span></label>;
        })}</div>}
      </fieldset>
      {submit.error&&<><Notice error={submit.error}/><button type="button" className="btn secondary" onClick={()=>void cache.invalidateQueries({queryKey:['attempt',id]})}>Проверить состояние теста</button></>}
      <div className="quiz-cta">
        <p className="hint" aria-live="polite">
          {q.kind==='multiple'&&multiple.length ? 'Выбрано вариантов: '+multiple.length+'. ' : null}
          После подтверждения изменить ответ нельзя.
        </p>
        <button className="btn accent" disabled={!ready||submit.isPending} type="submit">{submit.isPending?'Сохраняем…':'Подтвердить ответ'}<ArrowRight size={18}/></button></div>
    </form>
  </>;
}

export default function Quiz({attempt,onExit}:{attempt:UseQueryResult<Attempt>;onExit:()=>void}) {
  if(attempt.isLoading)return <Loading/>;
  if(!attempt.data)return <><Notice error={attempt.error}/><button className="btn secondary" onClick={()=>void attempt.refetch()}>Повторить</button></>;
  if(attempt.data.done)return <Results attempt={attempt.data}/>;
  return <QuestionForm key={attempt.data.question.position} attempt={attempt.data} onExit={onExit}/>;
}
