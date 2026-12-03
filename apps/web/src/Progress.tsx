import { Award, BookOpen, Clock3, Compass, Flame, Star, Trophy } from 'lucide-react';
import type {Progress,Session} from './api';

const icons={first:Compass,perfect:Star,clock:Clock3,explorer:BookOpen,historian:Trophy,week:Flame};
const format = new Intl.DateTimeFormat('ru-BY',{dateStyle:'medium',timeZone:'Europe/Minsk'});
export default function ProgressView({progress:p,session,busy,practice}:{progress:Progress;session?:Session;busy:boolean;practice:()=>void}) {
  const scores=p.history.slice(0,10).reverse();
  return <><h1 className="page-title">Ваш прогресс</h1>
    <div className="stats">
      <article><span>Тестов пройдено</span><strong>{p.tests}</strong></article>
      <article><span>Ответов</span><strong>{p.answers}</strong></article>
      <article><span>Точность</span><strong>{p.accuracy===null?'—':p.accuracy+'%'}</strong></article>
      <article><span>Серия дней</span><strong>{p.streak}</strong></article>
    </div>
    {!p.tests&&<p className="notice">{session?'После первого теста здесь появятся ваши результаты.':'Откройте historia. через Telegram, чтобы сохранять прогресс.'}</p>}
    {scores.length>0&&<section className="section"><h2>Последние результаты</h2><div className="chart" role="group" aria-label="Динамика результатов">
      {scores.map(x=><a href={'#/attempt/'+x.id} key={x.id} title={x.title+' · '+format.format(new Date(x.finished_at))}
        aria-label={x.title+', '+x.percent+'%'}><span>{x.percent}%</span><i style={{height:Math.max(3,x.percent)+'%'}}/></a>)}</div></section>}
    {p.mistakes>0&&<div className="feature"><TargetIcon/><div><strong>Работа над ошибками</strong><p>Заданий для тренировки: {p.mistakes}.</p></div>
      <button className="btn accent" disabled={busy||!!session?.active} onClick={practice}>Тренироваться</button></div>}
    {p.topics.length>0&&<section className="section"><h2>Темы для повторения</h2><div className="list">
      {p.topics.filter(x=>x.average<80).slice(0,8).map(x=><a href={'#/books/'+x.textbook+'/'+x.id} key={x.id}><span>{x.title}</span><b>{x.average}%</b></a>)}
      {!p.topics.some(x=>x.average<80)&&<p className="notice">Средняя точность по изученным темам — от 80%.</p>}</div></section>}
    {p.achievements.length>0&&<section className="section"><h2>Достижения</h2><div className="badges">
      {p.achievements.map(a=>{const Icon=icons[a.id as keyof typeof icons]??Award;return <article key={a.id} className={a.earned?'earned':''}>
        <Icon size={26}/><b>{a.title}</b><small>{a.description}</small><small>{a.earned?'Получено':'Ещё не получено'}</small></article>;})}</div></section>}
    {p.history.length>0&&<section className="section"><h2>История тестов</h2><div className="list">
      {p.history.map(x=><a href={'#/attempt/'+x.id} key={x.id}><span>{x.title}<small>{format.format(new Date(x.finished_at))}</small></span><b>{x.percent}%</b></a>)}</div></section>}
  </>;
}
function TargetIcon(){return <Compass/>;}
