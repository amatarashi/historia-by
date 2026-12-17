import {test,expect} from '@playwright/test';

test('history page retains four small portraits and a low-contrast archival photograph',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort());
  await page.goto('/');
  const rows=await page.evaluate(async()=>{
    const detector='/apps/web/src/figures.ts',layout='/apps/web/src/sheet.ts';
    const {findFigures}=await import(detector);
    const {composeSheet}=await import(layout);
    const photo=new Image();
    photo.src='/apps/web/src/assets/archive/station-640.webp';await photo.decode();
    const results=[];
    for(const opacity of [1,.23,.12]){
      const c=document.createElement('canvas');c.width=1440;c.height=1920;
      const g=c.getContext('2d')!;
      g.fillStyle='#eee';g.fillRect(0,0,c.width,c.height);
      const names=['П. М. Гаврилов','Е. М. Фомин','И. Н. Зубачёв','Петя Клыпа'];
      g.font='24px Georgia';
      for(let j=0;j<4;j++){
        const x=105+j*320;
        g.save();g.globalAlpha=opacity;
        const shade=g.createLinearGradient(x,0,x+218,0);
        shade.addColorStop(0,'#999');shade.addColorStop(1,'#ccc');
        g.fillStyle=shade;g.fillRect(x,70,218,265);
        g.fillStyle='#333';g.beginPath();g.ellipse(x+107,163,58,77,0,0,7);g.fill();
        g.fillStyle='#888';g.beginPath();g.ellipse(x+107,182,52,68,0,0,7);g.fill();
        g.fillStyle='#222';g.beginPath();g.ellipse(x+107,335,104,75,0,Math.PI,2*Math.PI);g.fill();
        g.restore();g.fillStyle='#222';g.fillText(names[j],x,374);
      }
      const line='Среди защитников Брестской крепости были представители более чем 30 национальностей.';
      for(let i=0;i<20;i++)g.fillText(line,100,470+i*39);
      g.filter='grayscale(1)';g.globalAlpha=opacity;
      g.drawImage(photo,300,1320,840,430);
      g.filter='none';g.globalAlpha=1;
      g.fillText('Архивная фотография',300,1810);
      const jpeg=new Image();jpeg.src=c.toDataURL('image/jpeg',.65);await jpeg.decode();g.drawImage(jpeg,0,0);
      const figures=findFigures(c);
      const out=composeSheet(c,[],[...names,line,'Архивная фотография'].join('\n'),figures);
      const data=out.getContext('2d').getImageData(0,0,1440,1920).data;
      const faces=names.map((_,j)=>data[4*(175*1440+210+320*j)]);
      results.push({opacity,figures,faces});
    }
    return results;
  });
  for(const row of rows){
    const detail=JSON.stringify(row);
    expect.soft(row.figures,detail).toHaveLength(5);
    expect.soft(Math.max(...row.faces),detail).toBeLessThan(236);
    for(const f of row.figures)expect.soft(f.y+f.h<.195||f.y>.65,detail).toBeTruthy();
    const photo=row.figures.find((f:{y:number})=>f.y>.65);
    expect.soft(photo?.w??0,detail).toBeGreaterThan(.55);
  }
});

test('joins line-end word breaks and keeps colour even without a detected region',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort());
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const layout='/apps/web/src/sheet.ts',scan='/apps/web/src/scan.ts';
    const {readingText}=await import(layout);
    const {facsimile}=await import(scan);
    const detector='/apps/web/src/figures.ts';
    const {findFigures}=await import(detector);
    const c=document.createElement('canvas');c.width=800;c.height=1000;
    const g=c.getContext('2d')!;
    g.fillStyle='#eee';g.fillRect(0,0,800,1000);
    g.fillStyle='white';g.beginPath();g.arc(310,150,76,0,Math.PI*2);g.fill();
    const glare=findFigures(c);
    g.fillStyle='#223388';g.fillRect(210,330,43,42);
    const out=facsimile(c).getContext('2d');
    return {glare,text:readingText('12—15-лет-\nние подростки добывали необхо-\nдимую воду.\nВоенно-\nисторический музей\n32-й день'),
      mark:Array.from(out.getImageData(230,350,1,1).data),white:Array.from(out.getImageData(10,10,1,1).data)};
  });
  expect(result.glare).toEqual([]);
  expect(result.text).toBe('12—15-летние подростки добывали необходимую воду.\nВоенно-исторический музей\n32-й день');
  expect(result.mark[2]).toBeGreaterThan(result.mark[0]+80);
  expect(result.white).toEqual([255,255,255,255]);
});
