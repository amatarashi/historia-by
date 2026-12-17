import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {facsimile} from './scan';
import {composeSheet,type PrintBox} from './sheet';
import {decodeScan,type ScanPage} from './useTranscripts';

type Layout={paused:boolean;positions:Map<string,PrintBox[]>};
const SheetContext=createContext<Layout|null>(null);

export function SheetProvider({positions,paused,children}:Layout&{children:ReactNode}){
  return <SheetContext.Provider value={{positions,paused}}>{children}</SheetContext.Provider>;
}

export function Sheet({page,scan}:{page:string;scan:ScanPage}){
  const {positions,paused}=useContext(SheetContext)!;
  const output=useRef<HTMLDivElement>(null);
  const [exact,setExact]=useState(false);
  const [zoom,setZoom]=useState(false);
  const [state,status]=useState('Собираю лист…');
  const [ready,setReady]=useState(false);
  const uncertain=scan.text?.split(/[^\p{L}\d]+/u).find(s=>/^[зЗоО0-9]{2,}$/.test(s)&&/[зЗоО]/.test(s));
  useEffect(()=>{
    const target=output.current!;
    const controller=new AbortController();
    const {signal}=controller;
    setReady(false);
    async function render(){
      if(!exact&&scan.text===null&&paused){status('Идёт распознавание…');return;}
      if(!exact&&!scan.text?.trim()&&!scan.figures?.length){
        status('Не удалось выделить текст или рисунки. Откройте оригинал и проверьте разметку.');
        return;
      }
      const frame=await decodeScan(scan.image);
      if(signal.aborted)return;
      const canvas=exact?facsimile(frame):composeSheet(frame,positions.get(page)??[],scan.text??'',scan.figures??[]);
      canvas.setAttribute('role','img');
      canvas.setAttribute('aria-label','Белый лист с текстом и рисунками');
      target.replaceChildren(canvas);
      setReady(true);
      status(exact?'Показан обработанный снимок. Правки текста видны в наборной версии.':scan.text?.trim()?'':'Текст не распознан. Показаны выделенные рисунки.');
    }
    void render().catch(()=>{if(!signal.aborted)status('Не удалось собрать лист. Откройте оригинал.');});
    return ()=>{controller.abort();target.replaceChildren();};
  },[page,scan.image,scan.text,scan.figures,positions,paused,exact]);
  function download(){
    output.current?.querySelector('canvas')?.toBlob(blob=>{
      if(!blob){status('Не удалось создать файл.');return;}
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);link.download='Historia-'+page.slice(0,8)+'.png';
      link.click();window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    },'image/png');
  }
  return <>
    <div ref={output} className={'sheet-layout'+(!ready?' pending':'')+(zoom?' enlarged':'')}/>
    {!exact&&uncertain&&<small>Проверьте «{uncertain}» в режиме «Как на бумаге». Сканер мог перепутать цифры и буквы.</small>}
    {state&&<small aria-live="polite">{state}</small>}
    <div className="sheet-tools sheet-actions">
      <button type="button" onClick={()=>setExact(!exact)}>{exact?'К наборному тексту':'Как на бумаге'}</button>
      <button type="button" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?'Уменьшить':'Увеличить'}</button>
      <button type="button" disabled={!ready} onClick={download}>Скачать PNG</button>
    </div>
  </>;
}
