import { expect,test,type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { database,fixture } from '../db';
import { telegramUser } from '../../supabase/functions/_shared/telegram';

let server:Awaited<ReturnType<typeof database>>;
const token='only-used-in-browser-tests';
let failConfirmation=false;
test.beforeAll(async()=>{
  server=await database();
  await server.api(500,'admin.import',{questions:fixture()},true);
  if(process.env.HISTORIA_CAPTURE)await mkdir('screenshots',{recursive:true});
});
test.afterAll(async()=>{await server.db.close();});

async function telegram(page:Page,user:number,invalid=false,legacy=false){
  const init=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:user})});
  const secret=createHmac('sha256','WebAppData').update(token).digest();
  init.set('hash',invalid?'0'.repeat(64):createHmac('sha256',secret).update([...init].map(([k,v])=>k+'='+v).join('\n')).digest('hex'));
  await page.route('https://telegram.org/**',route=>route.abort());
  await page.addInitScript(raw=>{
    const listeners=new Map<string,()=>void>();
    (window as any).Telegram={WebApp:{initData:raw,colorScheme:'dark',ready(){},expand(){},
      isVersionAtLeast(){return true;},isFullscreen:false,
      requestFullscreen(){this.isFullscreen=true;listeners.get('fullscreenChanged')?.();},
      exitFullscreen(){this.isFullscreen=false;listeners.get('fullscreenChanged')?.();},
      openTelegramLink(url:string){sessionStorage.setItem('test-telegram-link',url);},
      enableClosingConfirmation(){document.documentElement.dataset.closeConfirmation='true';},
      disableClosingConfirmation(){delete document.documentElement.dataset.closeConfirmation;},
      close(){document.documentElement.dataset.appClosed='true';},
      onEvent(name:string,listener:()=>void){listeners.set(name,listener);},
      offEvent(name:string){listeners.delete(name);},
      BackButton:{show(){},hide(){},onClick(listener:()=>void){listeners.set('backButtonClicked',listener);},
        offClick(){listeners.delete('backButtonClicked');},click(){listeners.get('backButtonClicked')?.();}},HapticFeedback:{impactOccurred(){}}}};
  },init.toString());
  await page.route('https://historia.test/api',async route=>{
    const request=route.request();
    const uid=await telegramUser(request.headers()['x-telegram-init-data']??'',token);
    if(!uid){await route.fulfill({status:401,json:{error:'telegram_auth'}});return;}
    const {action,input}=request.postDataJSON();
    if(action==='confirm'&&failConfirmation){failConfirmation=false;await route.abort('internetdisconnected');return;}
    const payload=await server.api(uid,action,input,uid===500);
    if(legacy&&action==='bootstrap')delete payload.canDiscard;
    await route.fulfill({status:payload.error?409:200,json:payload});
  });
}
async function shoot(page:Page,name:string) {
  if(!process.env.HISTORIA_CAPTURE)return;
  const scrollY=await page.evaluate(()=>window.scrollY);
  for(const image of await page.locator('img[loading="lazy"]').all()){
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(img=>(img as HTMLImageElement).decode().catch(()=>undefined));
  }
  await page.evaluate(y=>window.scrollTo(0,y),scrollY);
  await page.screenshot({path:'screenshots/'+name+'.png',fullPage:true,animations:'disabled',scale:'css'});
}
test('guest catalog fits a small mobile viewport and the theme switch works',async({page})=>{
  await page.route('https://telegram.org/**',route=>route.abort());
  await page.setViewportSize({width:320,height:740});
  await page.emulateMedia({colorScheme:'dark'});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'История ближе, чем кажется.'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.setViewportSize({width:390,height:844});
  await shoot(page,'01-home');
  if(process.env.HISTORIA_CAPTURE){
    await page.setViewportSize({width:1440,height:1040});
    await shoot(page,'01-home-desktop');
    await page.setViewportSize({width:390,height:844});
  }
  await expect(page.getByRole('tab',{name:'Время княжеств'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('link',{name:'Открыть экспозицию'})).toHaveAttribute('href','#/books/10-2');
  await page.getByRole('button',{name:'Следующая экспозиция'}).click();
  await expect(page.getByRole('tab',{name:'Век перемен'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('img',{name:'Виленский вокзал · цветная реконструкция'})).toBeVisible();
  await page.locator('.hero-figure img').evaluate(img=>(img as HTMLImageElement).decode());
  await shoot(page,'01-station');
  await page.getByRole('tab',{name:'Век перемен'}).press('ArrowRight');
  await expect(page.getByRole('tab',{name:'Новейшая история'})).toBeFocused();
  await expect(page.getByRole('link',{name:'Открыть экспозицию'})).toHaveAttribute('href','#/books/11-2');
  await page.getByRole('button',{name:'Переключить тему'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.getByRole('navigation',{name:'Основная навигация'}).getByText('Учебники').click();
  await expect(page.locator('.book img')).toHaveCount(4);
  await page.getByRole('button',{name:'11 класс',exact:true}).click();
  await expect(page.locator('.book')).toHaveCount(2);
  await expect(page.getByRole('button',{name:'11 класс',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Все классы',exact:true}).click();

  for(const image of await page.locator('.book img').all()){
    await image.scrollIntoViewIfNeeded();
    await expect.poll(()=>image.evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await expect(page.locator('.book img').first()).toHaveAttribute('loading','lazy');
  await shoot(page,'02-catalog-light');
  await page.getByRole('link',{name:/10 КЛАСС · ЧАСТЬ 1/}).click();
  const sections=page.getByRole('navigation',{name:'Разделы учебника'});
  await expect(sections).toBeVisible();
  await page.setViewportSize({width:320,height:740});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.setViewportSize({width:390,height:844});
  await shoot(page,'02-volume-mobile');
  if(process.env.HISTORIA_CAPTURE){
    await page.setViewportSize({width:1440,height:1040});
    await shoot(page,'02-volume-desktop');
    await page.setViewportSize({width:390,height:844});
  }
  await sections.getByRole('button',{name:'Все разделы'}).click();
  const rows=page.locator('.contents-row');
  const testable=await rows.filter({has:page.getByText('Есть тесты',{exact:true})}).count();
  expect(testable).toBeGreaterThan(0);
  await page.getByRole('button',{name:'С тестами',exact:true}).click();
  await expect(page.getByRole('button',{name:'С тестами',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(rows).toHaveCount(testable);
  await expect(rows.filter({has:page.getByText('Есть тесты',{exact:true})})).toHaveCount(testable);
  await page.getByRole('button',{name:'С тестами',exact:true}).click();
  await page.getByRole('textbox',{name:'Поиск параграфов'}).fill('Происхождение');
  await expect(page.getByRole('link',{name:/Происхождение человека/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Древнейшие верования/})).toHaveCount(0);
  await shoot(page,'02-library-light');
  await page.getByRole('link',{name:/Происхождение человека/}).click();
  await expect(page.getByText('60 вопросов в банке параграфа')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Вариант 6',exact:true})).toBeVisible();
  await shoot(page,'03-variants');
  await page.getByRole('navigation',{name:'Основная навигация'}).getByText('Профиль').click();
  await expect(page.getByRole('heading',{name:'Оформление'})).toBeVisible();
  await shoot(page,'07-profile-light');
  await page.getByRole('link',{name:'Источники изображений'}).click();
  await expect(page.getByRole('link',{name:'CC BY-SA 4.0',exact:true}).first()).toBeVisible();
  await shoot(page,'08-image-credits');
});
test('Telegram fullscreen can be entered and exited from the same page',async({page})=>{
  await telegram(page,504);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#/books/10-1/10-1-1');
  await page.getByRole('button',{name:'На весь экран',exact:true}).click();
  await page.getByRole('button',{name:'Выйти из полноэкранного режима'}).click();
  await expect(page.getByRole('button',{name:'На весь экран',exact:true})).toBeVisible();
  await expect(page).toHaveURL(/#\/books\/10-1\/10-1-1$/);
});
test('Telegram fullscreen clears the status bar and controls on mobile in both themes',async({page})=>{
  await telegram(page,504);
  await page.goto('/#/books');
  const header=page.locator('.top');
  const setInsets=(screen:number,controls:number)=>page.evaluate(([screen,controls])=>{
    const root=document.documentElement.style;
    root.setProperty('--tg-safe-area-inset-top',`${screen}px`);
    root.setProperty('--tg-content-safe-area-inset-top',`${controls}px`);
  },[screen,controls]);

  await expect(header).toHaveCSS('padding-top','0px');
  await page.getByRole('button',{name:'На весь экран',exact:true}).click();
  await setInsets(54,48);
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(header).toHaveCSS('padding-top','102px');
  await page.getByRole('button',{name:'Переключить тему'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await expect(header).toHaveCSS('padding-top','102px');
  await page.getByRole('button',{name:'Выйти из полноэкранного режима'}).click();
  await setInsets(0,0);
  await expect(header).toHaveCSS('padding-top','0px');
});
test('the public catalog opens with storage disabled',async({page})=>{
  await page.route('https://telegram.org/**',route=>route.abort());
  await page.addInitScript(()=>{
    Object.defineProperty(window,'localStorage',{get:()=>{throw new DOMException('Denied','SecurityError');}});
  });
  await page.goto('/#/books');
  await expect(page.locator('.book')).toHaveCount(4);
  await page.getByRole('button',{name:'Переключить тему'}).click();
  await expect(page.locator('.book')).toHaveCount(4);
});
test('a stalled request times out and can be retried',async({page})=>{
  await telegram(page,505);
  await page.addInitScript(()=>{
    const fetch=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      if (input!=='https://historia.test/api' || sessionStorage.getItem('test-release')) return fetch(input,init);
      sessionStorage.setItem('test-stalled','yes');
      return new Promise((_,reject)=>{
        if (init?.signal?.aborted) {
          reject(init.signal.reason);
          return;
        }
        init?.signal?.addEventListener('abort',()=>reject(init.signal?.reason),{once:true});
      });
    };
  });
  await page.clock.install();
  await page.goto('/#/books');
  await page.waitForFunction(()=>sessionStorage.getItem('test-stalled')==='yes');
  await page.clock.runFor(18_100);
  await expect(page.getByRole('alert')).toContainText('Проверьте соединение');
  await page.evaluate(()=>sessionStorage.setItem('test-release','yes'));
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await expect(page.locator('.book')).toHaveCount(4);
});
test('numbered tests resume after reload and recover after interrupted submission',async({page})=>{
  await telegram(page,501);
  await page.goto('/#/books/10-1/10-1-1');
  const first=page.locator('article').filter({has:page.getByRole('heading',{name:'Вариант 1',exact:true})});
  const second=page.locator('article').filter({has:page.getByRole('heading',{name:'Вариант 2',exact:true})});
  await expect(first.getByRole('button',{name:'10 вопросов'})).toBeVisible();
  await expect(second.getByRole('button',{name:'20 вопросов'})).toBeVisible();
  await first.getByRole('button',{name:'10 вопросов'}).click();
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  await page.evaluate(()=>{
    window.Telegram!.WebApp.HapticFeedback!.impactOccurred=()=>{throw new Error('Unsupported feedback');};
  });
  await shoot(page,'04-quiz');
  await page.getByRole('radio',{name:'Вариант A'}).check();
  failConfirmation=true;
  await page.getByRole('button',{name:'Подтвердить ответ'}).click();
  await expect(page.getByRole('alert')).toContainText('Проверьте соединение');
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  await page.getByRole('button',{name:'Подтвердить ответ'}).click();
  await expect(page.getByText('Вопрос 2 из 10')).toBeVisible();
  await page.reload();
  for(let i=2;i<=10;i++) {
    await expect(page.getByText('Вопрос '+i+' из 10',{exact:true})).toBeVisible();
    await page.getByRole('radio',{name:'Вариант A'}).check();
    await page.getByRole('button',{name:'Подтвердить ответ'}).click();
  }
  await expect(page.getByRole('heading',{name:'10 из 10 верно'})).toBeVisible();
  await page.getByRole('button',{name:'Поделиться в Telegram'}).click();
  const shared=await page.evaluate(()=>sessionStorage.getItem('test-telegram-link'));
  const title=await page.locator('h1').innerText();
  const query=new URL(shared!).search.slice(1);
  // Telegram clients can percent-decode without treating '+' as a space.
  const params=Object.fromEntries(query.split('&').map(parameter=>parameter.split('=').map(decodeURIComponent)));
  expect(params.url).toBe('https://t.me/HistoriaBYBot?startapp');
  expect(params.text).toBe(`Мой результат в Historia BY\n${title}\nВерных ответов: 10 из 10 (100%)`);
  await page.locator('.review-list summary').first().click();
  await expect(page.getByText('Верный ответ:',{exact:true}).first()).toBeVisible();
  await shoot(page,'05-results');
  await page.getByRole('link',{name:'Прогресс',exact:true}).click();
  await expect(page.getByText('Первое путешествие')).toBeVisible();
  await page.getByRole('button',{name:'7 дней',exact:true}).click();
  await expect(page.getByRole('button',{name:'7 дней',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('link',{name:'Разбор попытки',exact:true})).toBeVisible();
  await page.getByText('Все попытки за период',{exact:false}).click();
  await expect(page.locator('.journal-history[open] .list a')).toHaveCount(1);
  await page.getByRole('button',{name:'Только полученные',exact:true}).click();
  await expect(page.getByRole('button',{name:'Только полученные',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByText('Ещё не получено',{exact:true})).toHaveCount(0);
  await shoot(page,'06-progress');
  if(process.env.HISTORIA_CAPTURE){
    await page.setViewportSize({width:1440,height:1040});
    await shoot(page,'06-progress-desktop');
    await page.setViewportSize({width:390,height:844});
  }
  await page.goto('/#/books/10-1/10-1-1');
  await second.getByRole('button',{name:'20 вопросов'}).click();
  for(let i=1;i<=20;i++) {
    await expect(page.getByText('Вопрос '+i+' из 20',{exact:true})).toBeVisible();
    await page.getByRole('radio',{name:i<=5?'Вариант B':'Вариант A'}).check();
    await page.getByRole('button',{name:'Подтвердить ответ'}).click();
  }
  await expect(page.getByRole('heading',{name:'15 из 20 верно'})).toBeVisible();
  await page.getByRole('link',{name:'Прогресс',exact:true}).click();
  const timeline=page.getByRole('group',{name:'Динамика результатов'});
  await expect(timeline.getByRole('button')).toHaveCount(2);
  await timeline.getByRole('button',{name:/Вариант 1, 100%/}).click();
  await expect(page.locator('.journal-attempt-score')).toHaveText('100%');
  await page.setViewportSize({width:320,height:740});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.setViewportSize({width:390,height:844});
  await shoot(page,'06-progress-trend');
  if(process.env.HISTORIA_CAPTURE){
    await page.getByRole('button',{name:'Переключить тему'}).click();
    await page.setViewportSize({width:1440,height:1040});
    await shoot(page,'06-progress-trend-desktop');
  }
});
test('forged sessions and students cannot open the owner panel',async({page})=>{
  await telegram(page,503,true);
  await page.goto('/#/admin');
  await expect(page.getByRole('alert')).toContainText('Сессия истекла');
  await expect(page.getByRole('heading',{name:'Панель владельца'})).toHaveCount(0);
  await shoot(page,'09-error');
});
test('owner can use the dashboard and preview student view',async({page})=>{
  await telegram(page,500);
  let release: (()=>void) | undefined;
  if(process.env.HISTORIA_CAPTURE){
    const pause=new Promise<void>(resolve=>{release=resolve;});
    await page.route('https://historia.test/api',async route=>{
      await pause;
      await route.fallback();
    },{times:1});
  }
  await page.goto('/#/admin');
  if(release){
    try{
      await expect(page.getByRole('status',{name:'Загрузка'})).toBeVisible();
      await shoot(page,'10-loading');
    } finally {release();}
  }
  await expect(page.getByRole('heading',{name:'Панель владельца'})).toBeVisible();
  await shoot(page,'11-owner');
  await page.getByRole('button',{name:'Настройки',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Режим технических работ'})).toBeVisible();
  await shoot(page,'12-owner-settings');
  await page.getByRole('button',{name:'Вид ученика'}).click();
  await expect(page.getByRole('link',{name:'Панель владельца'})).toHaveCount(0);
  await page.getByRole('button',{name:'Выйти из просмотра'}).click();
  await expect(page.getByRole('link',{name:'Панель владельца'})).toBeVisible();
});

test('unfinished tests require confirmation and can be cancelled or replaced',async({page})=>{
  const uid=556;
  await telegram(page,uid);
  await page.goto('/#/books/10-1/10-1-1');
  const variant=(number:number)=>page.locator('.variant').filter({has:page.getByRole('heading',{name:'Вариант '+number,exact:true})})
    .getByRole('button',{name:/Начать|10 вопросов/});
  await variant(1).click();
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-close-confirmation','true');
  const first=(await server.api(uid,'bootstrap')).active;
  await page.getByRole('button',{name:'Закрыть тест'}).click();
  const exit=page.getByRole('dialog',{name:'Вы точно хотите выйти из теста?'});
  await expect(exit).toBeVisible();
  await exit.getByRole('button',{name:'Нет'}).click();
  await expect(exit).toBeHidden();
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  expect((await server.api(uid,'bootstrap')).active).toBe(first);
  await page.evaluate(()=>((window as any).Telegram.WebApp.BackButton.click()));
  await exit.getByRole('button',{name:'Да'}).click();
  await expect(page).toHaveURL(/#\/books\/10-1\/10-1-1$/);
  await expect(page.locator('html')).not.toHaveAttribute('data-close-confirmation','true');
  expect((await server.api(uid,'bootstrap')).active).toBe(null);

  const abandoned=await server.api(uid,'start',{paragraphs:['10-1-1'],size:10,mode:'test',variant:1});
  await page.reload();
  await expect(page.getByText('У вас есть незавершённый тест.')).toBeVisible();
  await variant(2).click();
  const replacement=page.getByRole('dialog',{name:'Начать другой тест?'});
  await replacement.getByRole('button',{name:'Да'}).click();
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  expect((await server.api(uid,'bootstrap')).active).not.toBe(abandoned.id);
  expect((await server.api(uid,'attempt',{id:abandoned.id})).error).toBe('not_found');
  await page.getByRole('button',{name:'Выйти из теста'}).click();
  await exit.getByRole('button',{name:'Отменить тест и закрыть приложение'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-closed','true');
  await expect(page.locator('html')).not.toHaveAttribute('data-close-confirmation','true');
  expect((await server.api(uid,'bootstrap')).active).toBe(null);
});

test('the previous server can leave a test safely while keeping its answers',async({page})=>{
  const uid=557;
  await telegram(page,uid,false,true);
  await page.goto('/#/books/10-1/10-1-1');
  await page.locator('.variant').first().getByRole('button',{name:'10 вопросов'}).click();
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  const id=(await server.api(uid,'bootstrap')).active;
  await page.getByRole('button',{name:'Выйти из теста'}).click();
  const exit=page.getByRole('dialog',{name:'Вы точно хотите выйти из теста?'});
  await expect(exit.getByText(/Ваши ответы сохранятся/)).toBeVisible();
  await exit.getByRole('button',{name:'Да'}).click();
  await expect(page).toHaveURL(/#\/books\/10-1\/10-1-1$/);
  expect((await server.api(uid,'bootstrap')).active).toBe(id);
});
