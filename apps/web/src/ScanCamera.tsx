import {useEffect,useRef,useState} from 'react';
import {Camera,Check} from 'lucide-react';
import {PageDetector,scanFrame} from './scan';

export default function ScanCamera({save,close,count}:{save:(page:HTMLCanvasElement)=>Promise<void>;close:()=>void;count:number}){
  const video=useRef<HTMLVideoElement>(null);
  const [status,setStatus]=useState('Запрашиваем доступ к камере…');
  const [ready,setReady]=useState(false);
  const [saving,setSaving]=useState(false);
  const [auto,setAuto]=useState(true);
  const capture=useRef<()=>void>(()=>{});
  const settings=useRef({auto,save});
  settings.current={auto,save};
  useEffect(()=>{
    const view=video.current!;
    const sample=document.createElement('canvas');
    sample.width=96;sample.height=128;
    const ctx=sample.getContext('2d',{willReadFrequently:true})!;
    const detector=new PageDetector();
    let stream:MediaStream|undefined,timer:number|undefined,disposed=false,busy=false;
    const stop=()=>{
      disposed=true;
      stream?.getTracks().forEach(track=>track.stop());
      window.clearInterval(timer);
      view.srcObject=null;
      setReady(false);
    };
    const pause=()=>{
      if(document.hidden){stop();setStatus('Камера остановлена. Вернитесь в конспект и откройте её снова.');}
    };
    capture.current=async()=>{
      if(busy||disposed||!view.videoWidth)return;
      busy=true;setSaving(true);setStatus('Сохраняем страницу…');
      detector.mark();
      try{
        await settings.current.save(scanFrame(view,view.videoWidth,view.videoHeight));
        if(!disposed){setStatus('Сохранено. Переверните страницу.');navigator.vibrate?.(50);}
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
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}},audio:false});
        if(disposed){stream.getTracks().forEach(track=>track.stop());return;}
        view.srcObject=stream;
        await view.play();
        if(disposed)return;
        setReady(true);setStatus('Удерживайте лист неподвижно.');
        timer=window.setInterval(()=>{
          if(busy||view.readyState<2)return;
          const w=view.videoWidth,h=view.videoHeight;
          ctx.drawImage(view,w*.1,h*.1,w*.8,h*.8,0,0,sample.width,sample.height);
          if(detector.sample(ctx.getImageData(0,0,sample.width,sample.height).data)&&settings.current.auto)capture.current();
        },240);
      }catch{
        if(disposed)return;
        stop();
        setStatus('Камера недоступна. Разрешите доступ к ней в настройках Telegram или загрузите фото и PDF из конспекта.');
      }
    }
    void start();
    document.addEventListener('visibilitychange',pause);
    return ()=>{document.removeEventListener('visibilitychange',pause);stop();};
  },[]);
  return <div className="scan-camera">
    <p>Положите лист на стол и держите телефон прямо над ним. Все края должны быть в кадре. Дождитесь сохранения перед перелистыванием.</p>
    <video muted playsInline ref={video} aria-label="Предпросмотр камеры"/>
    <strong role="status">{status} · Страниц {count}</strong>
    <label><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Автосъёмка после остановки</label>
    <div className="actions">
      <button className="btn accent" disabled={!ready||saving} onClick={()=>capture.current()}><Camera size={18}/>Снять вручную</button>
      <button className="btn secondary" disabled={saving} onClick={close}><Check size={18}/>К конспекту</button>
    </div>
  </div>;
}
