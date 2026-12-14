import { expect,test,type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { database } from '../db';
import { telegramProfile } from '../../supabase/functions/_shared/telegram';

test('developer grants the teacher role and the teacher receives an invited learner',async({browser,page})=>{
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
