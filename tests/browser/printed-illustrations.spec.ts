import {test,expect} from '@playwright/test';
import {database} from '../db';

test('recovers missing halftone artwork from a tilted saved scan through student view',async({page})=>{
  test.setTimeout(65000);
  const {db,api}=await database();
  try{
    const teacher=7321,student=7322;
    await api(teacher,'bootstrap');
    await api(7300,'admin.teacher',{id:String(teacher),enabled:true},true);
    await api(teacher,'teacher.create',{grade:11});
    const [{id:group,invite}]=await api(teacher,'teacher.groups');
    await api(student,'bootstrap');
    await api(student,'student.join',{invite,name:'Иван Ученик'});
    const {id:note}=await api(teacher,'teacher.noteCreate',{group,title:'Рисунок из архива'});
    const image=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=960;c.height=1280;
      const g=c.getContext('2d')!;
      g.fillStyle='#755539';g.fillRect(0,0,960,1280);
      g.translate(91,34);g.rotate(.052);
      const grad=g.createLinearGradient(0,0,825,0);
      grad.addColorStop(0,'#939391');grad.addColorStop(1,'#fafaf5');
      g.fillStyle=grad;g.fillRect(0,0,825,1180);
      g.font='24px Georgia';g.fillStyle='#252525';
      ['История Беларуси','Полоцк и Минск','Кревская уния 1385 года'].forEach((s,i)=>g.fillText(s,44,130+i*76));
      for(let y=0;y<180;y+=10)for(let x=0;x<240;x+=10){
        if(Math.hypot((x-120)*.75,y-90)<86)g.fillRect(x+230,445+y,4,4);
      }
      g.fillText('Франциск Скорина',44,810);
      return c.toDataURL('image/jpeg',.92).split(',')[1];
    });
    const body={group,note,page:crypto.randomUUID()};
    await api(teacher,'teacher.noteAdd',{...body,text:'П',figures:[],image});
    let uid=teacher;
    await page.route('https://telegram.org/**',r=>r.abort());
    await page.addInitScript(()=>Object.assign(window,{Telegram:{WebApp:{initData:'test',ready(){},expand(){},onEvent(){},offEvent(){},
      BackButton:{show(){},hide(){},onClick(){},offClick(){}}}}}));
    await page.route('https://historia.test/api',async route=>{
      const {action,input}=route.request().postDataJSON();
      await route.fulfill({json:await api(uid,action,input)});
    });
    await page.goto('/#/teacher');
    await page.getByRole('button',{name:/Рисунок из архива/}).click();
    const modal=page.getByRole('dialog');
    await expect(modal.getByText('Добавить рисунок с листа',{exact:true})).toBeVisible();
    await modal.getByRole('button',{name:'Как на бумаге'}).click();
    await expect(modal.locator('canvas')).toBeVisible();
    await expect(modal.locator('canvas')).not.toHaveAttribute('data-typeset',/.+/);
    await modal.getByText('К наборному тексту').click();
    await expect(modal.locator('canvas')).toHaveAttribute('data-typeset','1');
    await modal.getByText('Прочитать заново').click();
    await expect(modal.locator('figure img')).toBeVisible({timeout:30000});
    await expect(modal.getByRole('textbox')).toHaveValue(/1385/);
    await modal.getByText('Сохранить текст').click();
    await modal.getByText('Опубликовать для группы').click();
    await expect(modal).toHaveCount(0);
    uid=student;
    const saved=await api(student,'student.notePage',body);
    expect(saved.figures).toHaveLength(1);
    expect(saved.image).toEqual(image);
    expect(saved.text).toContain('Полоцк');
    await page.goto('/');await page.reload();
    await page.getByRole('button',{name:/Рисунок из архива/}).click();
    const canvas=modal.locator('canvas');
    await expect(canvas).toBeVisible();
    const marks=await canvas.evaluate(node=>{
      const c=node as HTMLCanvasElement;
      const data=c.getContext('2d')!.getImageData(.34*c.width,.42*c.height,.12*c.width,.05*c.height).data;
      let dark=0;
      for(let i=0;i<data.length;i+=4)if(data[i]<100)dark++;
      return dark;
    });
    expect(marks).toBeGreaterThan(300);
  }finally{await db.close();}
});

test('isolates fine outlines and pale fills without masking paragraphs',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort());
  await page.goto('/');
  const cases=await page.evaluate(async()=>{
    const path='/apps/web/src/figures.ts';
    const {findFigures}=await import(path);
    const results=[];
    for(const size of [0,1,2,3,4,5,6,7,12,14,16,19,21,24,28,32]){
      const c=document.createElement('canvas');c.width=960;c.height=1280;
      const g=c.getContext('2d')!;
      g.fillStyle='#755539';g.fillRect(0,0,960,1280);
      g.translate(91,34);g.rotate(.052);
      const grad=g.createLinearGradient(0,0,825,0);
      grad.addColorStop(0,'#939391');grad.addColorStop(1,'#fafaf5');
      g.fillStyle=grad;g.fillRect(0,0,825,1180);
      g.strokeStyle='#696969';g.lineWidth=1;
      if(size>=12){
        g.font=size+'px Arial';g.fillStyle='#373737';g.filter='blur(.55px)';
        const lines=['Первое упоминание Полоцка в летописи относится к 862 году.','Франциск Скорина начал печатать книги в Праге в 1517 году.','Важную роль в жизни города играло вече.','В 1569 году в Люблине была заключена уния.'];
        for(let i=0;i<28;i++)g.fillText(lines[i%4],44,85+i*size*1.14);
      }else if(size<=1){
        if(size){g.setLineDash([6,7]);g.lineWidth=2;}
        g.strokeRect(200,350,312,202);
      }else if(size===4){
        for(let i=0;i<6;i++)g.strokeRect(210,330+i*44,320,34);
      }else if(size===5){
        g.strokeStyle='#333';g.beginPath();g.ellipse(335,420,150,95,0,0,Math.PI*2);g.stroke();
      }else{
        g.fillStyle=size===2?'#959595':size===3?'#a8a8a8':size===6?'#bad6dd':'#636363';
        g.fillRect(200,350,312,202);
        if(size===3){g.fillStyle='#343434';g.font='19px Arial';g.fillText('Рисунок',248,480);}
      }
      results.push({size,figures:findFigures(c)});
    }
    return results;
  });
  for(const {size,figures} of cases){
    expect(figures,'case '+size).toHaveLength(size<12?1:0);
    if(size<12){
      const f=figures[0];
      expect(f.w).toBeGreaterThan(.2);
      expect(f.h).toBeGreaterThan(.12);
      expect(f.x).toBeLessThan(.45);
      expect(f.x+f.w).toBeGreaterThan(.5);
    }
  }
});
