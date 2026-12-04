const assets = import.meta.glob('./assets/archive/*.{avif,webp}', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
}) as Record<string, string>;

export type ArchiveFile = 'mir' | 'pripyat' | 'map-1613' | 'station' | 'minsk-modern';

export function ArchiveImage({file, alt = '', priority = false}: {file: ArchiveFile; alt?: string; priority?: boolean}) {
  const panorama = file === 'mir';
  const widths = panorama ? [480, 960] : [320, 640];
  const sizes = priority ? '(max-width: 760px) 95vw, min(80vw, 1060px)' :
    '(max-width: 760px) 46vw, min(25vw, 335px)';
  const url = (width: number, format: string) => assets[`./assets/archive/${file}-${width}.${format}`];
  const srcSet = (format: string) => widths.map(width => `${url(width, format)} ${width}w`).join(', ');

  return <picture className="archive-image" data-art={file}>
    <source type="image/avif" srcSet={srcSet('avif')} sizes={sizes}/>
    <img alt={alt} src={url(widths[0], 'webp')} srcSet={srcSet('webp')} sizes={sizes}
      width={widths[1]} height={panorama ? 600 : file === 'pripyat' ? 427 : 480}
      loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined}
      decoding={priority ? 'auto' : 'async'}/>
  </picture>;
}
