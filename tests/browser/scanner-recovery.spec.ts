import {test,expect} from '@playwright/test';
import {database} from '../db';

test('scanner recovers from camera loss, an interrupted upload and an image-only PDF',async({browser,page})=>{
  test.setTimeout(55000);
  const {db,api}=await database();
  try{
    const uid=6001;
    await api(uid,'bootstrap');
    await api(6000,'admin.teacher',{id:String(uid),enabled:true},true);
    await api(uid,'teacher.create',{grade:11});
    const [{id:group}]=await api(uid,'teacher.groups');
    const {id:note}=await api(uid,'teacher.noteCreate',{group,title:'Тест сканера'});
    const ids:string[]=[];
    const errors:string[]=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('https://telegram.org/**',r=>r.abort());
    await page.addInitScript(()=>{
      let back=()=>{};
      Object.assign(window,{Telegram:{WebApp:{initData:'test',ready(){},expand(){},onEvent(){},offEvent(){},
        BackButton:{show(){},hide(){},onClick(fn:()=>void){back=fn;},offClick(){back=()=>{};}}}},
        pressBack:()=>back()});
      let denied=true;
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
        if(denied){denied=false;throw new DOMException('Denied','NotAllowedError');}
        const c=document.createElement('canvas');
        const paint=c.getContext('2d')!;
        setInterval(()=>paint.fillRect(0,0,20,20),100);
        return c.captureStream(10);
      }});
    });
    await page.route('https://historia.test/api',async route=>{
      const {action,input}=route.request().postDataJSON();
      const json=await api(uid,action,input);
      if(action==='teacher.noteAdd'){
        ids.push(input.page);
        if(ids.length===1){await route.abort('internetdisconnected');return;}
      }
      await route.fulfill({json});
    });
    await page.setViewportSize({width:320,height:680});
    await page.goto('/#/teacher?tgWebAppVersion=8.0');
    await page.getByRole('button',{name:/Тест сканера/}).click();
    const modal=page.getByRole('dialog');
    await modal.getByText('Сканировать').click();
    await expect(modal.getByText(/Камера недоступна/)).toBeVisible();
    await modal.getByText('Включить камеру').click();
    await expect(modal.getByText('Снять вручную')).toBeEnabled();
    await page.evaluate(()=>{
      const track=(document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0];
      track.dispatchEvent(new Event('ended'));
    });
    await expect(modal.getByText(/Доступ к камере прерван/)).toBeVisible();
    await page.evaluate(()=>(window as any).pressBack());
    await expect(modal.getByText('Сканировать')).toBeVisible();
    const files=modal.locator('input[type=file]');
    await files.setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('bad')});
    await expect(modal.getByRole('alert')).toContainText('PDF повреждён');
    const paper=await browser.newPage();
    await paper.setContent('<canvas width="710" height="920"></canvas>');
    await paper.evaluate(()=>{
      const paint=document.querySelector('canvas')!.getContext('2d')!;
      paint.font='32px Arial';
      paint.fillText('История Беларуси',50,220);
      paint.fillText('Великие города',50,295);
    });
    const pdf=await paper.pdf({printBackground:true});
    await paper.close();
    await files.setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:pdf});
    await modal.getByText('Повторить отправку').click();
    await expect(modal.locator('.transcript')).toContainText('Беларуси',{timeout:20000});
    expect(ids).toEqual([ids[0],ids[0]]);
    expect((await api(uid,'teacher.notes',{group}))[0]).toMatchObject({id:note,pages:[ids[0]]});
    expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.evaluate(()=>(window as any).pressBack());
    await expect(modal).toHaveCount(0);
    expect(errors).toEqual([]);
  }finally{await db.close();}
});
