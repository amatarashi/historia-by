import {test,expect} from '@playwright/test';

for(const [width,height] of [[360,540],[600,800],[900,1200],[1200,900],[1240,1754],[1600,2200]]){
  test('rebuilds text and drawings at '+width+'×'+height,async({page})=>{
    await page.route('https://telegram.org/**',r=>r.abort());
    await page.goto('/');
    const results=await page.evaluate(async({w,h})=>{
      const path='/apps/web/src/sheet.ts';
      const {composeSheet}=await import(path);
      const samples=[];
      for(const lighting of ['white','shadow','desk','low','warm']){
        const source=document.createElement('canvas');
        source.width=w;source.height=h;
        const ctx=source.getContext('2d',{willReadFrequently:true})!;
        ctx.fillStyle='#584130';ctx.fillRect(0,0,w,h);
        const paper=ctx.createLinearGradient(0,0,w,0);
        paper.addColorStop(0,lighting==='shadow'?'#9c9c9c':lighting==='low'?'#b0b0b0':lighting==='warm'?'#f8eadc':'white');
        paper.addColorStop(1,lighting==='low'?'#b0b0b0':'white');
        const edge=lighting==='desk'?Math.round(w*.05):0;
        ctx.fillStyle=paper;ctx.fillRect(edge,edge,w-2*edge,h-2*edge);
        ctx.font=Math.floor(w*.045)+'px Arial';ctx.fillStyle='#111';
        const words=['Полацк','1385','Минск'];
        const boxes=words.map((word,i)=>{
          const x=Math.floor(w*(i===1?.7:.15)),y=Math.floor(h*(i===2?.84:.19));
          ctx.fillText(word,x,y);
          const m=ctx.measureText(word);
          return [(x-m.actualBoundingBoxLeft)/w*10000,(y-m.actualBoundingBoxAscent)/h*10000,
            (m.actualBoundingBoxLeft+m.actualBoundingBoxRight)/w*10000,
            (m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)/h*10000,word];
        });
        ctx.fillStyle='#2866b1';ctx.fillRect(w*.12,h*.31,w*.29,h*.27);
        ctx.fillStyle='#b64125';ctx.fillRect(w*.62,h*.42,w*.2,h*.2);
        ctx.fillStyle='#111';ctx.fillRect(.1*w,.7*h,.8*w,3);
        ctx.fillRect(.48*w,.27*h,2,.43*h);
        ctx.fillText('∑ → Ж',w*.55,h*.94);
        // These are the two regions selected by the teacher: chart and formula.
        const figures=[{x:.09,y:.25,w:.82,h:.47,at:.67,side:'center'},
          {x:.54,y:.865,w:.32,h:.09,at:1,side:'center'}];
        const rebuilt=composeSheet(source,boxes,words.join('\n'),figures);
        const W=rebuilt.width,H=rebuilt.height;
        const out=rebuilt.getContext('2d').getImageData(0,0,W,H).data;
        const pixel=(x:number,y:number)=>{
          const i=4*(Math.floor(y*H)*W+Math.floor(x*W));
          return Array.from(out.slice(i,i+3));
        };
        let unknown=0;
        for(let y=Math.floor(H*.88);y<H*.95;y++)for(let x=Math.floor(W*.55);x<W*.8;x++)
          if(out[4*(y*W+x)]<100)unknown++;
        let black=0;
        for(let i=0;i<Math.floor(.24*H)*W*4;i+=4)if(out[i]===0&&out[i+1]===0&&out[i+2]===0)black++;
        samples.push({black,lighting,white:pixel(.05,.5),corner:pixel(.005,.005),blue:pixel(.2,.4),red:pixel(.7,.5),
          horizontal:pixel(.4,.7+1/h)[0],vertical:pixel(.48+1/w,.48)[0],
          unknown,reset:Number(rebuilt.dataset.typeset),newPage:rebuilt!==source,
          previous:Array.from(ctx.getImageData(0,0,1,1).data)});
      }
      return samples;
    },{w:width,h:height});
    for(const row of results){
      expect(row.black).toBeGreaterThan(50);
      expect(row.newPage).toBe(true);
      expect(row.reset,row.lighting).toBe(3);
      expect(row.white,row.lighting).toEqual([255,255,255]);
      expect(row.corner,row.lighting).toEqual([255,255,255]);
      expect(row.blue).toEqual([40,102,177]);
      expect(row.red).toEqual([182,65,37]);
      expect(row.horizontal).toBeLessThan(80);
      expect(row.vertical).toBeLessThan(80);
      expect(row.unknown).toBeGreaterThan(10);
      if(row.lighting==='desk')expect(row.previous).toEqual([88,65,48,255]);
    }
  });
}

test('uses teacher corrections and never blends a dark photograph into the new page',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort());
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const path='/apps/web/src/sheet.ts';
    const {composeSheet}=await import(path);
    const input=document.createElement('canvas');
    input.width=720;input.height=980;
    const paint=input.getContext('2d')!;
    const calls:string[]=[];
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y){
      calls.push(text);
      original.call(this,text,x,y);
    };
    try{
      const positions=[[900,1400,300,120,'1666']];
      const text='История Беларуси\nПолоцк впервые упоминается в 862 году.';
      paint.fillStyle='#0a0908';paint.fillRect(0,0,720,980);
      const first=composeSheet(input,positions,text,[]);
      paint.fillStyle='#fff';paint.fillRect(0,0,720,980);
      const second=composeSheet(input,positions,text,[]);
      const same=first.toDataURL()===second.toDataURL();
      const long=composeSheet(input,[],Array(95).fill('Беларусь').join('\n')+'\nЗаключение',[]);
      return {same,calls,tall:long.height>first.height};
    }finally{CanvasRenderingContext2D.prototype.fillText=original;}
  });
  expect(result.same).toBe(true);
  expect(result.calls.join(' ')).toContain('в 862 году.');
  expect(result.calls.join(' ')).not.toContain('1666');
  expect(result.calls.at(-1)).toBe('Заключение');
  expect(result.tall).toBe(true);
});
