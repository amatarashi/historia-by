import { expect,test } from '@playwright/test';
import type { Question } from '../../apps/web/src/api';

test('long matching and ordering rows fit a narrow Telegram viewport',async({page})=>{
  const phrase='Положение горожан изменялось по мере развития торговли, ремесла и местного самоуправления.';
  const longLabel='Характеристика этого исторического процесса включает его причины, основные этапы и последствия для развития общества.';
  const matching:Question={position:1,kind:'match',prompt:'Установите соответствие между явлениями и их последствиями.',options:[
    {id:'left1',label:phrase,side:'left'},{id:'left2',label:phrase+' Второй пример.',side:'left'},
    {id:'right1',label:longLabel,side:'right'},{id:'right2',label:longLabel+' Второй пример.',side:'right'},
  ]};
  const ordering:Question={position:2,kind:'order',prompt:'Расположите события в хронологическом порядке.',options:[
    {id:'event1',label:longLabel},{id:'event2',label:phrase},
  ]};
  const id='bc922654-1713-4f69-be13-38c8e50e6721';
  await page.route('https://telegram.org/**',route=>route.abort());
  await page.addInitScript(()=>{
    const listeners=new Map<string,()=>void>();
    window.Telegram={WebApp:{
      initData:'fixture',colorScheme:'dark',ready(){},expand(){},openTelegramLink(){},
      isFullscreen:false,isVersionAtLeast(){return true;},
      requestFullscreen(){this.isFullscreen=true;listeners.get('fullscreenChanged')?.();},
      exitFullscreen(){this.isFullscreen=false;listeners.get('fullscreenChanged')?.();},
      BackButton:{show(){},hide(){},onClick(){},offClick(){}},
      onEvent(name,listener){listeners.set(name,listener);},offEvent(name){listeners.delete(name);},
    }};
  });
  await page.route('https://historia.test/api',route=>{
    const {action,input}=route.request().postDataJSON();
    if(action==='bootstrap')return route.fulfill({json:{role:'STUDENT',settings:{theme:'dark',notices:false},
      progress:{tests:0,answers:0,accuracy:null,streak:0,mistakes:0,history:[],topics:[],achievements:[]},
      active:id,canDiscard:true,maintenance:false,notifications:[],announcements:[]}});
    if(action==='catalog')return route.fulfill({json:[]});
    if(action==='confirm')expect(input.answer).toEqual({left1:'right1',left2:'right2'});
    return route.fulfill({json:{id,title:'Мобильная проверка',size:10,mode:'test',done:false,
      question:action==='confirm'?ordering:matching}});
  });
  await page.setViewportSize({width:320,height:680});
  await page.goto('/#/attempt/'+id);
  const rows=page.locator('.match'), first=rows.first();
  await expect(rows).toHaveCount(2);
  const fits=()=>page.locator('.question').evaluate(question=>{
    const frame=question.getBoundingClientRect();
    return document.documentElement.scrollWidth===window.innerWidth&&
      [...question.querySelectorAll('.answer, select, button')].every(element=>{
        const box=element.getBoundingClientRect();
        return box.left>=frame.left-1&&box.right<=frame.right+1;
      });
  });
  expect(await fits()).toBe(true);
  const label=await first.locator('span').boundingBox(), select=await first.locator('select').boundingBox();
  expect(select!.y).toBeGreaterThanOrEqual(label!.y+label!.height);
  await page.getByRole('button',{name:'На весь экран'}).click();
  await expect(page.getByRole('button',{name:'Выйти из полноэкранного режима'})).toBeVisible();
  expect(await fits()).toBe(true);
  await first.locator('select').selectOption('right1');
  await rows.nth(1).locator('select').selectOption('right2');
  await page.getByRole('button',{name:'Подтвердить ответ'}).click();
  await expect(page.locator('.arrange')).toHaveCount(2);
  expect(await fits()).toBe(true);
  await page.getByRole('button',{name:'Опустить'}).first().click();
  await expect(page.locator('.arrange').first()).toContainText(phrase);
  await page.setViewportSize({width:1280,height:840});
  expect(await fits()).toBe(true);
});
