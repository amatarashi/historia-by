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
        const rebuilt=composeSheet(source,boxes);
        const out=rebuilt.getContext('2d').getImageData(0,0,w,h).data;
        const pixel=(x:number,y:number)=>{
          const i=4*(Math.floor(y*h)*w+Math.floor(x*w));
          return Array.from(out.slice(i,i+3));
        };
        let unknown=0;
        for(let y=Math.floor(h*.88);y<h*.95;y++)for(let x=Math.floor(w*.55);x<w*.8;x++)
          if(out[4*(y*w+x)]<100)unknown++;
        samples.push({lighting,white:pixel(.05,.5),corner:pixel(.005,.005),blue:pixel(.2,.4),red:pixel(.7,.5),
          horizontal:pixel(.4,.7+1/h)[0],vertical:pixel(.48+1/w,.48)[0],
          unknown,reset:Number(rebuilt.dataset.typeset),newPage:rebuilt!==source,
          previous:Array.from(ctx.getImageData(0,0,1,1).data)});
      }
      return samples;
    },{w:width,h:height});
    for(const row of results){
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
