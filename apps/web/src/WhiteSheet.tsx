import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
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
  const [zoom,setZoom]=useState(false);
  const [state,status]=useState('Собираю лист…');
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const target=output.current!;
    const controller=new AbortController();
    const {signal}=controller;
    setReady(false);
    async function render(){
      if(scan.text===null&&paused){status('Идёт распознавание…');return;}
      if(!scan.text?.trim()&&!scan.figures?.length){
        status('Не удалось выделить текст или рисунки. Откройте оригинал и проверьте разметку.');
        return;
      }
      const frame=await decodeScan(scan.image);
      if(signal.aborted)return;
      const canvas=composeSheet(frame,positions.get(page)??[],scan.text??'',scan.figures??[]);
      canvas.setAttribute('role','img');
      canvas.setAttribute('aria-label','Белый лист с текстом и рисунками');
      target.replaceChildren(canvas);
      setReady(true);
      status(scan.text?.trim()?'':'Текст не распознан. Показаны выделенные рисунки.');
    }
    void render().catch(()=>{if(!signal.aborted)status('Не удалось собрать лист. Откройте оригинал.');});
    return ()=>{controller.abort();target.replaceChildren();};
  },[page,scan.image,scan.text,scan.figures,positions,paused]);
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
    {state&&<small aria-live="polite">{state}</small>}
    <div className="sheet-tools sheet-actions">
      <button type="button" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?'Уменьшить':'Увеличить'}</button>
      <button type="button" disabled={!ready} onClick={download}>Скачать PNG</button>
    </div>
  </>;
}
