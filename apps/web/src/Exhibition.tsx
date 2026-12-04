import { useId, useState, type KeyboardEvent } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Layers } from 'lucide-react';
import { ArchiveImage, type ArchiveFile } from './ArchiveImage';
import type { Book } from './api';

type VolumeDesign = {
  title: string;
  cover: ArchiveFile;
  hero: ArchiveFile;
  tone: 'amber' | 'cobalt' | 'teal' | 'rose';
  caption: string;
};

const volumes: Record<string, VolumeDesign> = {
  '10-1': { title: 'От истоков', cover: 'pripyat', hero: 'pripyat', tone: 'amber', caption: 'Древняя стоянка на Припяти · иллюстрация' },
  '10-2': { title: 'Время княжеств', cover: 'mir', hero: 'mir', tone: 'cobalt', caption: 'Мирский замок · цифровая иллюстрация' },
  '11-1': { title: 'Век перемен', cover: 'station', hero: 'station', tone: 'teal', caption: 'Виленский вокзал · цветная реконструкция' },
  '11-2': { title: 'Новейшая история', cover: 'minsk-modern', hero: 'minsk-modern', tone: 'rose', caption: 'Национальная библиотека Беларуси' },
};

export function volumeDesign(book: Book): VolumeDesign | undefined {
  return volumes[`${book.grade}-${book.part}`];
}

export default function Exhibition({books, attempt}: {books: Book[]; attempt?: string | null}) {
  const panelId = useId();
  const [selected, setSelected] = useState('10-2');
  const current = books.find(book => book.id === selected) ?? books[0];
  const design = (current && volumeDesign(current)) ?? volumes['10-2'];
  const index = current ? books.indexOf(current) : -1;
  const href = current ? '#/books/' + current.id : '#/books';

  function selectOffset(offset: number) {
    if (books.length > 1) setSelected(books[(index + offset + books.length) % books.length].id);
  }

  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index - 1 + books.length) % books.length; break;
      case 'ArrowRight': next = (index + 1) % books.length; break;
      case 'Home': next = 0; break;
      case 'End': next = books.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setSelected(books[next].id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return <section className="exhibition" data-tone={design.tone} aria-label="История Беларуси и мира">
    <div className="hero">
      <figure className="hero-figure" key={design.hero}>
        <ArchiveImage file={design.hero} priority alt={design.caption}/>
      </figure>
      <div className="hero-copy">
        <p className="eyebrow"><span className="edition-line"/>История Беларуси и мира</p>
        <h1>История ближе,<br/><em>чем кажется.</em></h1>
        <p className="hero-description">Четыре эпохи, школьные темы и тесты, которые помогают разобраться в истории.</p>
        <div className="hero-actions">
          <a className="btn accent" href={attempt ? '#/attempt/' + attempt : href}>
            {attempt ? 'Продолжить тест' : 'Открыть экспозицию'}<ArrowUpRight size={20}/>
          </a>
          <a className="hero-catalog" href="#/books">Все учебники <ArrowDownRight size={17}/></a>
        </div>
      </div>
      <div id={panelId} className="exhibit-panel" role={current ? 'tabpanel' : undefined}
        aria-labelledby={current ? panelId + '-tab-' + current.id : undefined}>
        <span className="exhibit-kicker"><Layers size={15}/> {current ? `${current.grade} класс · Часть ${current.part}` : 'Экспозиция'}</span>
        <h2>{current && !volumeDesign(current) ? current.subtitle : design.title}</h2>
        <p>{current?.subtitle}</p>
        <a href="#/sources" className="exhibit-credit">{design.caption}</a>
        {books.length > 1 && <div className="exhibit-controls">
          <button type="button" className="circle" aria-label="Предыдущая экспозиция" onClick={()=>selectOffset(-1)}><ArrowLeft size={17}/></button>
          <button type="button" className="circle" aria-label="Следующая экспозиция" onClick={()=>selectOffset(1)}><ArrowRight size={17}/></button>
        </div>}
      </div>
    </div>
    {books.length > 1 && <div className="exhibit-tabs" role="tablist" aria-label="Экспозиции по эпохам" onKeyDown={onTabKey}>
      {books.map((book, position) => {
        const active = book.id === current?.id;
        const volume = volumeDesign(book);
        return <button key={book.id} type="button" role="tab" className="exhibit-tab"
          id={panelId + '-tab-' + book.id} aria-controls={panelId} aria-selected={active} tabIndex={active ? 0 : -1}
          data-exhibit={volume?.tone} onClick={()=>setSelected(book.id)}>
          <span className="exhibit-index" aria-hidden="true">{String(position+1).padStart(2, '0')}</span>
          <span>{volume?.title ?? book.subtitle}</span>
          <span className="exhibit-indicator" aria-hidden="true"/>
        </button>;
      })}
    </div>}
  </section>;
}
