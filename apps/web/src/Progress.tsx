import { useState } from 'react';
import { ArrowRight, Award, BookOpen, Clock3, Compass, Flame, Star, Trophy } from 'lucide-react';
import type { History, Progress, Session } from './api';

const icons = {first:Compass, perfect:Star, clock:Clock3, explorer:BookOpen, historian:Trophy, week:Flame};
const format = new Intl.DateTimeFormat('ru-BY',{dateStyle:'medium',timeZone:'Europe/Minsk'});
const compactDate = new Intl.DateTimeFormat('ru-BY',{day:'numeric',month:'numeric',timeZone:'Europe/Minsk'});
const periods = [7, 30, null] as const;
type Period = (typeof periods)[number];

function ResultJournal({history}: {history:History[]}) {
  const [period, setPeriod] = useState<Period>(null);
  const [active, setActive] = useState<string>();
  const since = period ? Date.now() - period * 86_400_000 : 0;
  const filtered = history.filter(result=>new Date(result.finished_at).getTime() >= since);
  const chart = filtered.slice(0, 10).reverse();
  const current = chart.find(result=>result.id===active) ?? chart.at(-1);

  return <section className="journal-block">
    <div className="journal-section-head">
      <div><p className="eyebrow">История занятий</p><h2>Последние результаты</h2></div>
      <div className="grade-filter" role="group" aria-label="Период результатов">
        {periods.map(value=><button type="button" key={value??'all'} aria-pressed={period===value}
          onClick={()=>{setPeriod(value);setActive(undefined);}}>{value ? value+' дней' : 'Всё время'}</button>)}
      </div>
    </div>
    {current ? <>
      <div className={chart.length>1 ? "journal-chart-layout" : "journal-chart-layout single-attempt"}>
        {chart.length>1&&<div className="journal-chart" role="group" aria-label="Динамика результатов">
          {chart.map(result=><button type="button" key={result.id} aria-pressed={result.id===current.id}
            aria-label={result.title+', '+result.percent+'%'} onClick={()=>setActive(result.id)}>
            <span className="chart-track">
              <span className="chart-fill" style={{height: Math.max(4,result.percent)+'%'}}/>
            </span>
            <strong>{result.percent}%</strong>
            <small>{compactDate.format(new Date(result.finished_at))}</small>
          </button>)}
        </div>}
        <article className="journal-attempt" aria-live="polite">
          <div className="attempt-data">
            <small>{format.format(new Date(current.finished_at))}</small>
            <h3>{current.title}</h3>
            <p>{current.correct} из {current.total} верно</p>
          </div>
          <strong className="journal-attempt-score">{current.percent}%</strong>
          <a className="btn secondary attempt-action" href={'#/attempt/'+current.id}>Разбор попытки <ArrowRight size={17}/></a>
        </article>
      </div>
      <details className="journal-history">
        <summary>Все попытки за период <span>{filtered.length}</span></summary>
        <div className="list">
          {filtered.map(result=><a href={'#/attempt/'+result.id} key={result.id}>
            <span>{result.title}<small>{format.format(new Date(result.finished_at))}</small></span><b>{result.percent}%</b>
          </a>)}
        </div>
      </details>
    </>:<p className="notice">За этот период завершённых тестов пока нет.</p>}
  </section>;
}

export default function ProgressView({progress, session, busy, practice}: {
  progress:Progress; session?:Session; busy:boolean; practice:()=>void;
}) {
  const [onlyEarned, setOnlyEarned] = useState(false);
  const p = progress;
  const earned = p.achievements.filter(item=>item.earned).length;
  const review = p.topics.filter(topic=>topic.average<80);
  return <div className="journal-view">
    <header className="journal-cover">
      <div className="journal-cover-copy">
        <p className="eyebrow">Личный журнал</p>
        <h1 className="page-title">Ваш прогресс</h1>
        <p className="intro">{p.tests
          ? 'Откройте попытку, чтобы посмотреть ответы и решить, что повторить.'
          : 'Начните с параграфа. После первого теста здесь появятся ваши результаты.'}</p>
        {(session?.active || !p.tests)&&<a className="btn accent" href={session?.active ? '#/attempt/'+session.active : '#/books'}>
          {session?.active ? 'Продолжить тест' : 'Выбрать тему'} <ArrowRight size={18}/></a>}
      </div>
      <div className="journal-score">
        <Compass size={29} aria-hidden="true"/>
        <small>Средняя точность</small>
        <strong>{p.accuracy===null?'—':p.accuracy+'%'}</strong>
      </div>
    </header>
    <dl className="journal-metrics">
      <div><BookOpen size={19}/><dt>Тестов пройдено</dt><dd>{p.tests}</dd></div>
      <div><Clock3 size={19}/><dt>Ответов</dt><dd>{p.answers}</dd></div>
      <div><Flame size={19}/><dt>Серия дней</dt><dd>{p.streak}</dd></div>
    </dl>
    {!session&&<p className="journal-note">Откройте historia через Telegram, чтобы сохранять результаты.</p>}
    {p.history.length>0&&<ResultJournal history={p.history}/>}
    {p.mistakes>0&&<div className="feature journal-practice"><Compass size={22}/><div>
      <strong>Работа над ошибками</strong><p>Заданий для тренировки: {p.mistakes}.</p></div>
      <button className="btn accent" disabled={busy||!!(session?.active&&!session.canDiscard)} onClick={practice}>Тренироваться</button></div>}
    {p.topics.length>0&&<section className="journal-block"><h2>Темы для повторения</h2><div className="list">
      {review.slice(0,8).map(topic=><a href={'#/books/'+topic.textbook+'/'+topic.id} key={topic.id}><span>{topic.title}</span><b>{topic.average}%</b></a>)}
      {!review.length&&<p className="notice">Средняя точность по изученным темам — от 80%.</p>}
    </div></section>}
    {p.achievements.length>0&&<section className="journal-block">
      <div className="journal-section-head"><div><p className="eyebrow">{earned} из {p.achievements.length}</p><h2>Достижения</h2></div>
        <button className="btn secondary test-filter" aria-pressed={onlyEarned} onClick={()=>setOnlyEarned(value=>!value)}>Только полученные</button>
      </div>
      {onlyEarned&&!earned&&<p className="notice">Полученные достижения появятся здесь.</p>}
      <div className="badges">{p.achievements.filter(item=>!onlyEarned||item.earned).map(item=>{
        const Icon=icons[item.id as keyof typeof icons]??Award;
        return <article key={item.id} className={item.earned?'earned':''}>
          <Icon size={25}/><b>{item.title}</b><small>{item.description}</small><small>{item.earned?'Получено':'Ещё не получено'}</small>
        </article>;
      })}</div>
    </section>}
  </div>;
}
