import { expect,test,type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { database } from '../db';
import { telegramProfile } from '../../supabase/functions/_shared/telegram';

test('developer grants the teacher role and the teacher receives an invited learner',async({browser,page})=>{
  test.setTimeout(95000);
  const server=await database();
  const token='classroom-browser-fixture';
  const developer={id:800,first_name:'Разработчик'};
  const teacher={id:801,first_name:'Марина',last_name:'Сергеевна',username:'marina_teacher'};
  const student={id:802,first_name:'Анна'};
  async function launch(tab:Page,user:{id:number;first_name:string},startParam?:string){
    const data=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify(user)});
    if(startParam)data.set('start_param',startParam);
    data.sort();
    const key=createHmac('sha256','WebAppData').update(token).digest();
    data.set('hash',createHmac('sha256',key).update([...data].map(([k,v])=>k+'='+v).join('\n')).digest('hex'));
    await tab.route('https://telegram.org/**',route=>route.abort());
    await tab.addInitScript(raw=>{
      window.Telegram={WebApp:{
        initData:raw,colorScheme:'dark',ready(){},expand(){},openTelegramLink(url){sessionStorage.setItem('classroom-share',url);},
        BackButton:{show(){},hide(){},onClick(){},offClick(){}},onEvent(){},offEvent(){},
      }};
    },data.toString());
    await tab.route('https://historia.test/api',async route=>{
      const {action,input}=route.request().postDataJSON();
      const profile=await telegramProfile(route.request().headers()['x-telegram-init-data']??'',token);
      if(!profile){await route.fulfill({status:401,json:{error:'telegram_auth'}});return;}
      const payload=await server.api(profile.id,action,
        {...input,...(action==='bootstrap'?{_telegramProfile:profile}:{})},profile.id===developer.id);
      await route.fulfill({status:payload.error?403:200,json:payload});
    });
  }
  const teacherPage=await browser.newPage({baseURL:'http://127.0.0.1:4173',viewport:{width:1280,height:840}});
  const studentPage=await browser.newPage({baseURL:'http://127.0.0.1:4173',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    await launch(teacherPage,teacher);
    await teacherPage.goto('/#/profile');
    await expect(teacherPage.getByText('Ученик',{exact:true})).toBeVisible();
    await launch(page,developer);
    await page.goto('/#/admin');
    await page.getByRole('button',{name:'Пользователи',exact:true}).click();
    await page.getByRole('textbox',{name:'Поиск пользователей'}).fill('@marina_teacher');
    await page.getByRole('button',{name:'Найти',exact:true}).click();
    await page.getByText('Марина Сергеевна · Ученик',{exact:true}).click();
    await page.getByRole('button',{name:'Назначить учителем'}).click();
    await expect(page.getByText('Марина Сергеевна · Учитель',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Вид учителя'}).click();
    await expect(page.getByRole('heading',{name:'Кабинет учителя'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Создать группу «10 класс»'})).toHaveCount(0);
    await page.getByRole('button',{name:'Создать группу «11 класс»'}).click();
    const developerLink=page.getByRole('textbox',{name:'Ссылка для учеников'});
    await expect(developerLink).toBeVisible();
    await page.getByRole('link',{name:'Поделиться в Telegram'}).click();
    const shareUrl=await page.evaluate(()=>sessionStorage.getItem('classroom-share'));
    expect(new URL(shareUrl!).searchParams.get('url')).toBe(await developerLink.inputValue());
    expect(shareUrl).not.toContain('+');
    await page.getByRole('button',{name:'Выйти из просмотра'}).click();
    await page.getByRole('button',{name:'Вид ученика'}).click();
    await expect(page.getByRole('link',{name:'Панель владельца'})).toHaveCount(0);

    await teacherPage.reload();
    await teacherPage.getByRole('link',{name:'Кабинет учителя',exact:true}).click();
    await teacherPage.getByRole('button',{name:'Создать группу «11 класс»'}).click();
    const link=teacherPage.getByRole('textbox',{name:'Ссылка для учеников'});
    await expect(link).toBeVisible();
    await teacherPage.getByRole('link',{name:'Поделиться в Telegram'}).click();
    const teacherShare=await teacherPage.evaluate(()=>sessionStorage.getItem('classroom-share'));
    const sharedLink=new URL(teacherShare!).searchParams.get('url')!;
    expect(sharedLink).toBe(await link.inputValue());
    const invite=new URL(sharedLink).searchParams.get('startapp')!;
    await launch(studentPage,student,invite);
    await studentPage.goto('/');
    await studentPage.getByRole('textbox',{name:'Имя и фамилия'}).fill('Анна Ученица');
    await studentPage.getByRole('button',{name:'Вступить'}).click();
    await expect(studentPage.getByText('11 класс · Анна Ученица')).toBeVisible();
    await studentPage.reload();
    await expect(studentPage.getByText('11 класс · Анна Ученица')).toBeVisible({timeout:3000});
    await studentPage.goto('/#/');
    await studentPage.reload();
    await expect(studentPage.getByRole('heading',{name:'Вступить в группу'})).toHaveCount(0);
    await teacherPage.getByRole('button',{name:'Обновить результаты'}).click();
    await teacherPage.getByRole('button',{name:'Анна Ученица · Пройдено тестов: 0'}).click();
    await expect(teacherPage.getByText('Завершённых тестов пока нет.')).toBeVisible();
    await teacherPage.reload();
    await expect(link).toHaveValue(sharedLink);
    await expect(teacherPage.getByRole('button',{name:/Создать группу/})).toHaveCount(0);
    await expect(teacherPage.getByRole('button',{name:/Анна Ученица/})).toBeVisible();
    await teacherPage.setViewportSize({width:360,height:740});
    await teacherPage.getByText('Добавить конспект').click();
    await teacherPage.getByLabel('Название конспекта').fill('История Беларуси');
    await teacherPage.getByText('Создать черновик').click();
    const modal=teacherPage.getByRole('dialog');
    await teacherPage.evaluate(()=>{
      const camera=document.createElement('canvas');
      camera.width=960;camera.height=1280;
      const paint=camera.getContext('2d')!;
      const stream=camera.captureStream(20);
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>stream.clone()});
      let frame=0;
      setInterval(()=>{
        const second=document.body.dataset.nextSheet;
        paint.fillStyle='#eee';paint.fillRect(0,0,960,1280);
        paint.save();
        paint.translate(Math.sin(frame)*9,Math.cos(frame)*12);
        paint.rotate(.004*Math.sin(frame));
        if(frame++%3===0)paint.filter='blur(3px)';
        paint.fillStyle='black';paint.font='38px Arial';
        const lines=second?['Кревская уния','В 1385 году было заключено','соглашение в замке Крево.']:['История Беларуси','Минск и Полоцк','Древние города Беларуси'];
        lines.forEach((text,i)=>paint.fillText(text,90,(second?400:160)+i*80));
        if(!second){
          paint.fillStyle='#2675a5';paint.fillRect(220,500,520,340);
          paint.fillStyle='white';paint.fillRect(300,600,360,140);
        }
        paint.restore();
        if(!document.body.dataset.tilted||frame%3===0){
          paint.fillStyle='#fff';paint.beginPath();paint.arc(310,150,76,0,Math.PI*2);paint.fill();
        }
      },50);
    });
    await modal.getByText('Сканировать').click();
    await modal.getByLabel('Автосъёмка после остановки').check();
    await expect(modal.getByRole('status')).toContainText('Возможен блик',{timeout:8000});
    await expect(modal.getByRole('status')).toContainText('Страниц 0');
    await teacherPage.evaluate(()=>{document.body.dataset.tilted='yes';});
    await expect(modal.getByRole('status')).toContainText('Страниц 1',{timeout:25000});
    await teacherPage.evaluate(()=>{
      const camera=document.querySelector('video')!.srcObject as MediaStream;
      camera.getVideoTracks()[0].dispatchEvent(new Event('ended'));
    });
    await modal.getByText('Включить камеру').click();
    await expect(modal.getByRole('status')).toContainText('Этот лист уже сохранён',{timeout:20000});
    await expect(modal.getByRole('status')).toContainText('Страниц 1');
    await teacherPage.evaluate(()=>{document.body.dataset.nextSheet='yes';});
    await expect(modal.getByRole('status')).toContainText('Страниц 2',{timeout:20000});
    await modal.getByText('К конспекту').click();
    await expect(modal.locator('.full-note section')).toHaveCount(2);
    await expect(modal.locator('.full-note canvas').first()).toBeVisible();
    for(let i=0;i<2;i++)await modal.locator('.full-note section').nth(i).getByText('Показать текст').click();
    const sheets=await modal.locator('.full-note section').evaluateAll(nodes=>nodes.map(el=>Array.from(el.querySelectorAll('p'),p=>p.textContent).join(' ')));
    expect(sheets.map(s=>s.replace(/\s+/g,' ').trim())).toEqual(['История Беларуси Минск и Полоцк Древние города Беларуси','Кревская уния В 1385 году было заключено соглашение в замке Крево.']);
    await expect(modal.locator('.note-figure img')).toHaveCount(1);
    await modal.getByText('Страница 1 · Оригинал',{exact:false}).click();
    await modal.getByText('Настроить рисунки').click();
    await modal.getByLabel('Место рисунка 1').selectOption('1');
    await modal.getByText('Сохранить рисунки').click();
    await modal.getByText('Исправить текст').click();
    await modal.getByRole('textbox').fill('История Беларуси. Мінск і Полацк');
    await modal.getByText('Сохранить текст').click();
    await modal.getByText('Показать текст',{exact:true}).click();
    await expect(modal.locator('.transcript p')).toContainText('Мінск і Полацк');
    const paper=await browser.newPage();
    await paper.setContent('<h1>Page 1</h1><svg width="500" height="250"><circle cx="250" cy="125" r="115" fill="none" stroke="black" stroke-width="4"/></svg><p>After the drawing</p><div style="break-before:page"><div style="float:right;width:230px;height:290px;background:#35725f"></div><h1>Page 2</h1></div>');
    const pdf=await paper.pdf({printBackground:true});
    await paper.close();
    await modal.locator('input[type=file]').setInputFiles({name:'notes.pdf',mimeType:'application/pdf',buffer:pdf});
    await expect(modal.getByText('4 из 4')).toBeVisible({timeout:15000});
    expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await modal.getByText('Опубликовать для группы').click();
    await expect(modal).toHaveCount(0);
    await studentPage.reload();
    await studentPage.getByRole('button',{name:/История Беларуси/}).click();
    const reader=studentPage.getByRole('dialog');
    await expect(reader.locator('.full-note section')).toHaveCount(4);
    await expect(reader.locator('canvas').first()).toBeVisible();
    for(let i=0;i<4;i++)await reader.locator('.full-note section').nth(i).getByText('Показать текст').click();
    await expect(reader.locator('.full-note .note-figure')).toHaveCount(3);
    const middle=reader.locator('.full-note section').nth(2);
    await expect(middle.locator('.print-line').first().locator('p')).toContainText('Page 1');
    await expect(middle.locator('.print-line').nth(1).locator('figure + p')).toContainText('After the drawing');
    await expect(reader.locator('.full-note section').last().locator('figure.right')).toHaveCount(1);
    await reader.locator('.full-note section').first().scrollIntoViewIfNeeded();
    await expect(reader.locator('.full-note section').first().locator('figure img')).toBeVisible();
    await reader.getByText('Страница 1 · Оригинал').click();
    await expect(reader.getByText('1 из 4')).toBeVisible();
    await reader.getByText('Показать текст').click();
    await expect(reader.locator('.transcript p')).toContainText('Мінск і Полацк');
    await reader.getByRole('button',{name:'Следующая страница'}).click();
    await expect(reader.getByRole('img',{name:'Страница 2'})).toBeVisible();
    await reader.getByText('Показать текст').click();
    await expect(reader.locator('.transcript p')).toContainText('Кревская уния');
    await reader.getByRole('button',{name:'Следующая страница'}).click();
    await expect(reader.getByRole('img',{name:'Страница 3'})).toBeVisible();
    await reader.getByText('Показать текст').click();
    await expect(reader.locator('.transcript p').first()).toContainText('Page 1');
    await expect(reader.getByText('Сканировать')).toHaveCount(0);
    expect(await reader.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await reader.getByRole('button',{name:'Закрыть конспект'}).click();
    await teacherPage.getByRole('button',{name:'Заменить ссылку'}).click();
    await expect(link).not.toHaveValue(sharedLink);
    await studentPage.goto('/#/join/'+invite.slice(6));
    await expect(studentPage.getByRole('alert')).toContainText('Попросите учителя прислать новую ссылку');
  }finally{
    await teacherPage.close();
    await studentPage.close();
    await server.db.close();
  }
});
