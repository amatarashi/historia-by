const assets = import.meta.glob('./assets/archive/*.{avif,webp}', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
}) as Record<string, string>;

type ArchiveFile = 'mir' | 'willendorf' | 'map-1613' | 'station' | 'minsk-1944';

export function ArchiveImage({file, alt = ''}: {file: ArchiveFile; alt?: string}) {
  const hero = file === 'mir';
  const widths = hero ? [480, 960] : [320, 640];
  const sizes = hero ? '(max-width: 760px) 95vw, min(49vw, 710px)' :
    '(max-width: 760px) 46vw, min(23vw, 315px)';
  const url = (width: number, format: string) => assets[`./assets/archive/${file}-${width}.${format}`];
  const srcSet = (format: string) => widths.map(width => `${url(width, format)} ${width}w`).join(', ');

  return <picture className="archive-image" data-art={file}>
    <source type="image/avif" srcSet={srcSet('avif')} sizes={sizes}/>
    <img alt={alt} src={url(widths[0], 'webp')} srcSet={srcSet('webp')} sizes={sizes}
      width={widths[1]} height={hero ? 600 : 480}
      loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : undefined}
      decoding={hero ? 'auto' : 'async'}/>
  </picture>;
}
