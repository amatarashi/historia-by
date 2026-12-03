import { ArrowLeft } from 'lucide-react';

const commons = 'https://commons.wikimedia.org/wiki/File:';
const publicDomain = 'https://creativecommons.org/publicdomain/mark/1.0/';
const photos = [
  {
    title: 'Мирский замок',
    author: 'Ян Булгак',
    file: 'Mirski zamak, Zamkavy. Мірскі замак, Замкавы (J. Bułhak, 1925).jpg',
    license: 'Общественное достояние', terms: publicDomain,
  },
  {
    title: 'Виллендорфская Венера',
    author: 'Wellcome Library, London · M0000440',
    file: 'A female Paleolithic figurine, Venus of Willendorf Wellcome M0000440.jpg',
    license: 'CC BY 4.0', terms: 'https://creativecommons.org/licenses/by/4.0/',
  },
  {
    title: 'Смоленские ворота на карте Великого княжества Литовского, 1613',
    author: 'Томаш Маковский и Хессел Герритс',
    file: 'Brama Smolenska na mapie radziwillowskiej 1613.jpg',
    license: 'Общественное достояние', terms: publicDomain,
  },
  {
    title: 'Виленский вокзал в Минске, 1903',
    author: 'С. Некрасов',
    file: 'Miensk Vilenski, Pryvakzalny. Менск Віленскі, Прывакзальны (S. Niakrasaŭ, 1903).jpg',
    license: 'Общественное достояние', terms: publicDomain,
  },
  {
    title: 'Дом правительства в Минске, 3 июля 1944',
    author: 'Автор неизвестен · БЕЛТА',
    file: 'Miensk, Zacharaŭskaja, Dom uradu. Менск, Захараўская, Дом ураду (3.07.1944).jpg',
    license: 'Общественное достояние', terms: publicDomain,
  },
];

export default function PhotoCredits() {
  return <>
    <a className="subtle-link" href="#/"><ArrowLeft size={17}/> На главную</a>
    <h1 className="page-title">Источники изображений</h1>
    <p className="intro">Репродукции кадрированы, переведены в градации серого и сжаты для экрана.</p>
    <dl className="credits">
      {photos.map(photo => <div key={photo.file}>
        <dt>{photo.title}</dt>
        <dd>{photo.author}</dd>
        <dd><a href={commons + encodeURIComponent(photo.file.replaceAll(' ', '_'))}>Файл на Wikimedia Commons</a>
          <a href={photo.terms}>{photo.license}</a></dd>
      </div>)}
    </dl>
  </>;
}
