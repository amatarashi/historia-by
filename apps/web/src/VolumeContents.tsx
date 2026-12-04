import { useRef, useState } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Search, Shuffle } from 'lucide-react';
import type { Book, Progress } from './api';
import { ArchiveImage } from './ArchiveImage';
import { ExternalLink } from './ExternalLink';
import { volumeDesign } from './Exhibition';

type Props = {
  book: Book;
  progress: Progress;
  online: boolean;
  busy: boolean;
  start: (input: Record<string, unknown>) => void;
};

export default function VolumeContents({book, progress, online, busy, start}: Props) {
  const contents = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState(book.sections[0]?.id ?? 'all');
  const [query, setQuery] = useState('');
  const [onlyReady, setOnlyReady] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const design = volumeDesign(book);
  const paragraphs = book.sections.flatMap(section => section.paragraphs);
  const testable = paragraphs.filter(paragraph => paragraph.count > 0).length;
  const count = paragraphs.filter(paragraph => !chosen.length || chosen.includes(paragraph.id))
    .reduce((sum, paragraph) => sum + paragraph.count, 0);
  const search = query.trim().toLocaleLowerCase('ru');
  const completed = new Map(progress.topics.filter(topic=>topic.textbook===book.id).map(topic=>[topic.id,topic]));
  const sections = book.sections
    .filter(section => chapter === 'all' || section.id === chapter)
    .map(section => ({
      ...section,
      paragraphs: section.paragraphs.filter(p =>
        (!onlyReady || p.count > 0) && `§ ${p.number} ${p.title}`.toLocaleLowerCase('ru').includes(search),
      ),
    }))
    .filter(section => section.paragraphs.length);
  const visible = sections.reduce((total, section) => total + section.paragraphs.length, 0);

  function pickSection(id: string) {
    setChapter(id);
    setQuery('');
  }

  return <div className="volume-view">
    <a href="#/books" className="subtle-link journal-back"><ArrowLeft size={17}/> Все учебники</a>
    <header className={design ? 'volume-cover has-cover' : 'volume-cover'}>
      <div className="volume-intro">
        <p className="eyebrow">{book.grade} класс · Часть {book.part}</p>
        <h1 className="page-title">{design?.title ?? book.title}</h1>
        <p className="intro">{book.subtitle}</p>
        <dl className="volume-facts">
          <div><dt>Параграфы</dt><dd>{paragraphs.length}</dd></div>
          <div><dt>С тестами</dt><dd>{testable}</dd></div>
          {online && <div><dt>Пройдено</dt><dd>{completed.size}</dd></div>}
        </dl>
        <button type="button" className="btn secondary contents-jump" onClick={()=>{
          contents.current?.focus({preventScroll:true});
          contents.current?.scrollIntoView();
        }}>К оглавлению <ArrowDownRight size={17}/></button>
      </div>
      {design && <figure className="volume-art"><ArchiveImage file={design.cover} priority/><figcaption>{design.caption}</figcaption></figure>}
    </header>

    <div className="volume-layout">
      <aside className="volume-sidebar">
        <nav ref={contents} className="section-picker" tabIndex={-1} aria-label="Разделы учебника">
          <h2>Оглавление</h2>
          <button type="button" className="section-choice" aria-pressed={chapter==='all'} onClick={()=>pickSection('all')}>
            <BookOpen size={19}/><span>Все разделы</span>
          </button>
          {book.sections.map(section=><button type="button" className="section-choice" key={section.id}
            aria-pressed={chapter===section.id} aria-label={'Раздел '+section.number+'. '+section.title}
            onClick={()=>pickSection(section.id)}>
            <span className="section-index" aria-hidden="true">{section.number}</span>
            <span className="section-name">{section.title}</span>
            <span className="section-short" aria-hidden="true">Раздел {section.number}</span>
          </button>)}
        </nav>
        {book.id==='10-2'&&<details className="archive-detail">
          <summary>Карта ВКЛ, 1613 <ArrowDownRight size={17}/></summary>
          <ArchiveImage file="map-1613" alt="Карта Великого княжества Литовского Томаша Маковского"/>
          <ExternalLink className="subtle-link" href="https://commons.wikimedia.org/wiki/File:Mapa_1613.jpg">Карта в полном размере <ArrowUpRight size={15}/></ExternalLink>
        </details>}
      </aside>

      <div className="volume-contents">
        <div className="volume-tools">
          <label className="search"><Search size={20}/><input aria-label="Поиск параграфов"
            placeholder="Найти параграф" value={query} onChange={event=>{setQuery(event.target.value); setChapter('all');}}/></label>
          {testable>0&&<button type="button" className="btn secondary test-filter" aria-pressed={onlyReady}
            onClick={()=>setOnlyReady(value=>!value)}>С тестами</button>}
        </div>
        <p className="volume-count" role="status">Показано {visible} из {paragraphs.length} параграфов</p>

        {online&&testable>0&&<div className="feature volume-practice">
          <Shuffle size={20}/><div><strong>Случайный тест</strong>
            <p>{chosen.length ? 'Выбрано тем: '+chosen.length : 'Выберите параграфы или начните тест по всему учебнику.'}</p>
          </div>
          <button type="button" className="btn secondary" disabled={busy||count<10} onClick={()=>start({book:book.id,paragraphs:chosen,size:10})}>10 вопросов</button>
          <button type="button" className="btn secondary" disabled={busy||count<20} onClick={()=>start({book:book.id,paragraphs:chosen,size:20})}>20 вопросов</button>
        </div>}
        {sections.map(section=><section className="contents-section" key={section.id}>
          <div className="contents-heading"><span className="eyebrow">Раздел {section.number}</span><h2>{section.title}</h2></div>
          <div className="contents-list">
            {section.paragraphs.map(p=>{
              const stat = completed.get(p.id);
              return <div className="contents-row" key={p.id}>
                {online&&p.count>0&&<input type="checkbox" aria-label={'Включить § '+p.number+' в случайный тест'}
                  checked={chosen.includes(p.id)} onChange={event=>setChosen(prev=>event.target.checked?[...prev,p.id]:prev.filter(id=>id!==p.id))}/>}
                <a href={'#/books/'+book.id+'/'+p.id}>
                  <span className="paragraph-number">§ {p.number}</span>
                  <span><strong>{p.title}</strong>
                    {(p.count>0||stat)&&<small>{stat?'Лучший результат '+stat.best+'%':'Есть тесты'}</small>}</span>
                  <span className="contents-arrow" aria-hidden="true"><span>Открыть</span><ArrowRight size={17}/></span>
                </a>
              </div>;
            })}
          </div>
        </section>)}
        {!visible&&<div className="notice"><p>По выбранным условиям параграфы не найдены.</p>
          <button type="button" className="btn secondary" onClick={()=>{pickSection('all');setOnlyReady(false);}}>Сбросить фильтры</button></div>}
      </div>
    </div>
  </div>;
}
