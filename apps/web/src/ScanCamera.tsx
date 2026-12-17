import type {PrintBox} from './sheet';
import {findFigures,pictureSample,samePictures,type Figure} from './figures';
import {useEffect,useRef,useState} from 'react';
import {Camera,Check} from 'lucide-react';
import {PageDetector,bestFrame,samePrint} from './scan';

type Props={
  pending:number;
  recognize:(frame:HTMLCanvasElement,figures:Figure[])=>Promise<{text:string;confidence:number;boxes:PrintBox[]}>;
  save:(page:HTMLCanvasElement,text?:string,figures?:Figure[],boxes?:PrintBox[])=>Promise<void>;
  close:()=>void;
  count:number;
};
export default function ScanCamera({save,close,count,recognize,pending}:Props){
  const video=useRef<HTMLVideoElement>(null);
  const [status,setStatus]=useState('Запрашиваем доступ к камере…');
  const [ready,setReady]=useState(false);
  const [unavailable,setUnavailable]=useState(false);
  const [attempt,restart]=useState(0);
  const [saving,setSaving]=useState(false);
  const [auto,setAuto]=useState(false);
  const [glareWarning,setGlareWarning]=useState(false);
  const [preview,setPreview]=useState('');
  const capture=useRef<(manual?:boolean)=>void>(()=>{});
  const lastSaved=useRef<{text:string;pictures:Uint8ClampedArray}|null>(null);
  const settings=useRef({auto:auto&&!pending,save});
  settings.current={auto:auto&&!pending,save};
  useEffect(()=>{
    const view=video.current!;
    setUnavailable(false);setStatus('Запрашиваем доступ к камере…');
    setGlareWarning(false);
    const sample=document.createElement('canvas');
    sample.width=96;sample.height=128;
    const ctx=sample.getContext('2d',{willReadFrequently:true})!;
    ctx.imageSmoothingQuality='high';
    const detector=new PageDetector();
    let warned=false;
    let stream:MediaStream|undefined,timer:number|undefined,disposed=false,busy=false;
    const stop=()=>{
      disposed=true;
      stream?.getTracks().forEach(track=>track.stop());
      window.clearInterval(timer);
      view.srcObject=null;
      setReady(false);setUnavailable(true);
    };
    const pause=()=>{
      if(document.hidden&&!disposed){stop();setStatus('Камера остановлена. Включите её для продолжения.');}
    };
    capture.current=async(manual=false)=>{
      if(busy||disposed||!view.videoWidth)return;
      busy=true;setSaving(true);if(!warned)setStatus('Выбираю самый чёткий кадр…');
      detector.mark();
      try{
        const {frame,score,glare}=await bestFrame(view);
        if(disposed)return;
        if(frame&&glare&&!(manual&&warned)){
          detector.retry();
          warned=true;setGlareWarning(true);
          setStatus('Возможен блик на тексте. Слегка наклоните телефон или сдвиньте лист от лампы.');
          return;
        }
        warned=false;setGlareWarning(false);
        if(!frame||(!manual&&score<21)){
          detector.retry();
          setStatus('Лист размыт. Задержите его ещё на секунду.');
          return;
        }
        const figures=findFigures(frame);
        if(manual){
          setStatus('Сохраняю лист…');
          await settings.current.save(frame,undefined,figures);
          if(!disposed){
            setPreview(figures.length?'Выделено рисунков: '+figures.length:'Рисунки не найдены. Их можно выделить в конспекте.');
            setStatus('Лист сохранён. Можно снимать следующий.');
            navigator.vibrate?.(50);
          }
          return;
        }
        setStatus('Проверяю текст для автосъёмки…');
        const pictures=pictureSample(frame,figures);
        const result=await recognize(frame,figures);
        if(disposed)return;
        if(!figures.length&&(!/[а-яёіўa-z]{2}/i.test(result.text)||result.confidence<42)){
          setStatus('Текст неразборчив. Поднесите лист ближе и проверьте освещение.');
          detector.retry();
          return;
        }
        const last=lastSaved.current;
        if(last&&(samePrint(last.text,result.text)||(!result.text&&!last.text))&&samePictures(last.pictures,pictures)){
          setStatus('Этот лист уже сохранён. Покажите следующий.');
          return;
        }
        setStatus('Добавляю страницу в конспект…');
        await settings.current.save(frame,result.text,figures,result.boxes);
        lastSaved.current={text:result.text,pictures};
        if(!disposed){
          setPreview((figures.length?'Рисунков: '+figures.length+' · ':'')+result.text.slice(0,160));
          setStatus(result.confidence<78?'Сохранено. Проверьте текст в черновике.':'Сохранено. Покажите следующий лист.');
          navigator.vibrate?.(50);
        }
      }catch(error){
        if(!disposed){
          setAuto(false);
          setStatus(error instanceof Error?error.message:'Не удалось сохранить страницу. Повторите снимок.');
        }
      }finally{
        busy=false;setSaving(false);
      }
    };
    async function start(){
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:3200},height:{ideal:2400}},audio:false});
        if(disposed){stream.getTracks().forEach(track=>track.stop());return;}
        stream.getVideoTracks()[0]?.addEventListener('ended',()=>{
          if(disposed)return;
          stop();setStatus('Доступ к камере прерван. Включите её снова.');
        },{once:true});
        view.srcObject=stream;
        await view.play();
        if(disposed)return;
        setReady(true);setStatus('Поместите весь лист в кадр.');
        timer=window.setInterval(()=>{
          if(busy||view.readyState<2)return;
          const w=view.videoWidth,h=view.videoHeight;
          ctx.drawImage(view,w*.04,h*.04,w*.92,h*.92,0,0,sample.width,sample.height);
          if(detector.sample(ctx.getImageData(0,0,sample.width,sample.height).data,sample.width)&&settings.current.auto)capture.current();
        },240);
      }catch{
        if(disposed)return;
        stop();
        setStatus('Камера недоступна. Разрешите доступ к ней в настройках Telegram или загрузите фото и PDF из конспекта.');
      }
    }
    // Do not request permission twice when the view is immediately remounted.
    queueMicrotask(()=>{if(!disposed)void start();});
    document.addEventListener('visibilitychange',pause);
    return ()=>{document.removeEventListener('visibilitychange',pause);stop();};
  },[attempt]);
  return <div className="scan-camera" aria-busy={saving}>
    <p>Заполните кадр листом. После сохранения можно перелистывать. При ручной съёмке текст распознаётся в фоне.</p>
    <video hidden={unavailable} muted playsInline ref={video} aria-label="Предпросмотр камеры"/>
    <strong role="status" className={glareWarning?'scan-warning':undefined}>{status} · Страниц {count}</strong>
    {preview&&<small className="scan-preview">{preview}</small>}
    <label><input type="checkbox" checked={auto} disabled={!!pending} onChange={e=>setAuto(e.target.checked)}/> Автосъёмка после остановки</label>
    <div className="actions">
      {unavailable?<button className="btn accent" disabled={saving} onClick={()=>restart(n=>n+1)}>Включить камеру</button>:
      <button className="btn accent" disabled={!ready||saving} onClick={()=>capture.current(true)}><Camera size={18}/> {glareWarning?'Снять с бликом':'Снять вручную'}</button>}
      <button className="btn secondary" disabled={saving} onClick={close}><Check size={18}/>К конспекту</button>
    </div>
  </div>;
}
