import {test,expect} from '@playwright/test';
import {database} from '../db';

test('scanner recovers from camera loss, an interrupted PDF upload and lost OCR confirmation',async({browser,page})=>{
  test.setTimeout(80000);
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
    let writes=0;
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
        c.width=1200;c.height=1600;
        const paper=paint.createLinearGradient(0,0,1200,0);
        paper.addColorStop(0,'#bdbdbd');paper.addColorStop(1,'#eee');
        paint.fillStyle=paper;paint.fillRect(0,0,1200,1600);
        paint.fillStyle='#252525';paint.font='39px Georgia';
        paint.fillText('История Беларуси',100,140);
        paint.fillText('Полоцк и Минск',100,230);
        paint.setLineDash([12,3]);paint.lineWidth=4;paint.strokeStyle='#52657a';
        paint.strokeRect(310,420,550,360);
        paint.fillText('Кревская уния 1385 года',100,1000);
        setInterval(()=>paint.fillRect(0,0,2,2),100);
        return c.captureStream(10);
      }});
    });
    await page.route('https://historia.test/api',async route=>{
      const {action,input}=route.request().postDataJSON();
      const json=await api(uid,action,input);
      if(action==='teacher.noteText'&&++writes===1){await route.abort('internetdisconnected');return;}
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
    for(const [width,height] of [[320,680],[844,390]]){
      await page.setViewportSize({width,height});
      expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
    await page.setViewportSize({width:320,height:680});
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
    await paper.evaluate(()=>{
      const second=document.createElement('section');
      second.style.breakBefore='page';
      second.textContent='Вторая страница о Полоцке';
      document.body.append(second);
    });
    const pdf=await paper.pdf({printBackground:true});
    await paper.close();
    await files.setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:pdf});
    await modal.getByText('Повторить отправку').click();
    await modal.getByText('Показать текст').click();
    await expect(modal.locator('.transcript')).toContainText('Вторая страница',{timeout:20000});
    await modal.getByLabel('Предыдущая страница').click();
    await modal.getByRole('button',{name:/Распознать страницы/}).click({timeout:20000});
    await expect(modal.getByText(/Распознаём текст/)).toHaveCount(0);
    expect(writes).toBe(1);
    await modal.getByText('Показать текст').click();
    await expect(modal.locator('.transcript')).toContainText('Беларуси',{timeout:20000});
    expect(ids).toEqual([ids[0],ids[0],ids[2]]);
    expect(ids[2]).not.toBe(ids[0]);
    expect((await api(uid,'teacher.notes',{group}))[0]).toMatchObject({id:note,pages:[ids[0],ids[2]]});
    expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await modal.getByText('Сканировать').click();
    await modal.getByText('Снять вручную').click();
    await expect(modal.getByText(/Можно снимать следующий/)).toBeVisible();
    await expect(modal.getByText('Снять вручную')).toBeEnabled();
    await modal.getByText('К конспекту').click();
    await expect(modal.getByText(/Распознаём текст/)).toHaveCount(0,{timeout:30000});
    await modal.getByText('По страницам').click();
    const sheet=modal.locator('.illustrated-copy');
    await expect(sheet.locator('canvas')).toBeVisible();
    await expect.poll(()=>sheet.locator('canvas').evaluate(el=>Number(el.dataset.typeset))).toBeGreaterThan(1);
    await sheet.getByText('Увеличить').click();
    await expect(sheet.locator('.sheet-layout')).toHaveClass(/enlarged/);
    await sheet.getByText('Уменьшить').click();
    const file=page.waitForEvent('download');
    await sheet.getByText('Скачать PNG').click();
    expect((await file).suggestedFilename()).toMatch(/\.png$/);
    await sheet.getByText('Показать текст').click();
    await expect(sheet).toContainText('Полоцк');
    await expect(sheet).toContainText('1385');
    await expect(sheet.locator('figure img')).toBeVisible();
    await expect(sheet).toHaveCSS('background-color','rgb(255, 255, 255)');
    await sheet.getByText('Белый лист').click();
    await expect(sheet.locator('canvas')).toBeVisible();
    await sheet.getByText('Показать текст').click();
    await modal.getByText('Прочитать заново').click();
    await expect(modal.getByRole('textbox')).toHaveValue(/Полоцк/,{timeout:15000});
    await modal.getByText('Отмена',{exact:true}).click();
    await sheet.getByText('Показать текст').click();
    await expect(sheet).toContainText('Полоцк');
    await page.evaluate(()=>(window as any).pressBack());
    await expect(modal).toHaveCount(0);
    expect(errors).toEqual([]);
  }finally{await db.close();}
});
