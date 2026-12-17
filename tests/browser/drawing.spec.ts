import {test,expect} from '@playwright/test';

test('reconstructs pale maps, small seals and diagrams on tinted paper after JPEG storage',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort());
  await page.goto('/');
  const rows=await page.evaluate(async()=>{
    const detector='/apps/web/src/figures.ts',sheet='/apps/web/src/sheet.ts';
    const {findFigures}=await import(detector);
    const {composeSheet}=await import(sheet);
    const results=[];
    for(const warm of [false,true])for(const kind of ['map','seal','diagram','text']){
      const c=document.createElement('canvas');c.width=1200;c.height=1600;
      const g=c.getContext('2d')!;
      g.fillStyle=warm?'#f2dfbd':'#e6e6e6';g.fillRect(0,0,1200,1600);
      g.font='24px Arial';g.fillStyle='#353535';
      const text='Города и торговые пути Великого княжества Литовского';
      for(const y of [170,210,250,810,850,890])g.fillText(text,100,y);
      g.strokeStyle='#303030';g.lineWidth=3;
      if(kind==='map'){
        g.strokeStyle=warm?'#d4c19f':'#c8c8c8';g.lineWidth=1.6;
        g.beginPath();
        for(let i=0;i<121;i++){
          const a=Math.PI*i/60,r=1+.1*Math.sin(7*a)+.06*Math.cos(13*a);
          g.lineTo(600+235*r*Math.cos(a),540+158*r*Math.sin(a));
        }
        g.stroke();
      }else if(kind==='seal'){
        for(const r of [30,24]){g.beginPath();g.arc(600,540,r,0,2*Math.PI);g.stroke();}
      }else if(kind==='diagram'){
        g.strokeRect(400,470,400,140);g.fillStyle='#2469be';g.fillRect(450,500,130,80);
        g.fillStyle='#ba472a';g.fillRect(620,500,125,80);
      }
      const img=new Image();img.src=c.toDataURL('image/jpeg',.78);await img.decode();
      g.drawImage(img,0,0);
      const figures=findFigures(c);
      const out=composeSheet(c,[],text,figures);
      const data=out.getContext('2d').getImageData(0,0,1440,1920).data;
      const sample=(x:number,y:number)=>4*(Math.round(y*1.2)*1440+Math.round(x*1.2));
      let strokes=0;
      for(let y=330;y<750;y++)for(let x=310;x<890;x++)if(data[sample(x,y)+1]<190)strokes++;
      results.push({kind,warm,figures,strokes,white:data[sample(600,540)+2],blue:data[sample(500,530)+2]});
    }
    return results;
  });
  for(const row of rows){
    const detail=JSON.stringify(row);
    expect.soft(row.figures,detail).toHaveLength(row.kind==='text'?0:1);
    if(row.kind==='text')continue;
    expect.soft(row.white,detail).toBeGreaterThan(248);
    expect.soft(row.strokes,detail).toBeGreaterThan(row.kind==='seal'?300:900);
    if(row.kind==='diagram')expect.soft(row.blue,detail).toBeLessThan(210);
    for(const f of row.figures){
      expect.soft(f.y,detail).toBeGreaterThan(.16);
      expect.soft(f.y+f.h,detail).toBeLessThan(.48);
    }
  }
});

test('finds a missing drawing while retaining an overlapping manual selection',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort());
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const detector='/apps/web/src/figures.ts';
    const {additionalFigures}=await import(detector);
    const c=document.createElement('canvas');c.width=800;c.height=1000;
    const g=c.getContext('2d')!;
    g.fillStyle='white';g.fillRect(0,0,800,1000);
    g.strokeStyle='black';g.lineWidth=4;
    g.strokeRect(100,100,200,230);g.strokeRect(420,600,270,180);
    const saved=[{x:.09,y:.08,w:.32,h:.27,side:'left',at:0}];
    const found=additionalFigures(c,saved);
    return {found,again:additionalFigures(c,[...saved,...found])};
  });
  expect(result.found).toHaveLength(1);
  expect(result.found[0].y).toBeCloseTo(.6,1);
  expect(result.again).toEqual([]);
});
