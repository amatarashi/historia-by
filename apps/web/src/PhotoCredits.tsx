import { ArrowLeft } from 'lucide-react';
import { ExternalLink } from './ExternalLink';

const commons = 'https://commons.wikimedia.org/wiki/File:';
const publicDomain = 'https://creativecommons.org/publicdomain/mark/1.0/';
const photos = [
  {
    title: 'Мирский замок',
    author: 'Цифровая иллюстрация, созданная для historia.',
  },
  {
    title: 'Древняя стоянка на Припяти',
    author: 'Художественная иллюстрация для Historia BY, вдохновлённая древними стоянками на территории Беларуси.',
  },
  {
    title: 'Карта Великого княжества Литовского, 1613',
    author: 'Томаш Маковский',
    file: 'Mapa 1613.jpg',
    license: 'Общественное достояние', terms: publicDomain,
  },
  {
    title: 'Виленский вокзал в Минске',
    author: 'Цветная реконструкция по снимку С. Некрасова 1903 года.',
    file: 'Miensk Vilenski, Pryvakzalny. Менск Віленскі, Прывакзальны (S. Niakrasaŭ, 1903).jpg',
    license: 'Общественное достояние', terms: publicDomain,
  },
  {
    title: 'Национальная библиотека Беларуси',
    author: 'Agbarto, 2024',
    file: '2024.04.11 National Library of Belarus Building Minsk.jpg',
    license: 'CC BY-SA 4.0', terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
];

export default function PhotoCredits() {
  return <>
    <a className="subtle-link" href="#/"><ArrowLeft size={17}/> На главную</a>
    <h1 className="page-title">Источники изображений</h1>
    <p className="intro">Репродукции кадрированы и сжаты для экрана. Для репродукций действуют указанные лицензии.</p>
    <dl className="credits">
      {photos.map(photo => <div key={photo.title}>
        <dt>{photo.title}</dt>
        <dd>{photo.author}</dd>
        {photo.file&&photo.terms&&<dd><ExternalLink href={commons + encodeURIComponent(photo.file.replaceAll(' ', '_'))}>Файл на Wikimedia Commons</ExternalLink>
          <ExternalLink href={photo.terms}>{photo.license}</ExternalLink></dd>}
      </div>)}
    </dl>
  </>;
}
