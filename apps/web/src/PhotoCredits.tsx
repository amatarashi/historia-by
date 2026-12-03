import { ArrowLeft } from 'lucide-react';

const commons = 'https://commons.wikimedia.org/wiki/File:';
const publicDomain = 'https://creativecommons.org/publicdomain/mark/1.0/';
const photos = [
  {
    title: 'Мирский замок',
    author: 'Цифровая иллюстрация, созданная для historia.',
  },
  {
    title: 'Виллендорфская Венера',
    author: 'Mike Peel',
    file: 'At Vienna 2025 369.jpg',
    license: 'CC BY-SA 4.0', terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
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
        {photo.file&&<dd><a href={commons + encodeURIComponent(photo.file.replaceAll(' ', '_'))}>Файл на Wikimedia Commons</a>
          <a href={photo.terms}>{photo.license}</a></dd>}
      </div>)}
    </dl>
  </>;
}
