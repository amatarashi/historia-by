import {test,expect} from '@playwright/test';

for(const mode of ['auto','bel','fallback','faint'] as const){
  test('printed history notes – '+mode,async({page})=>{
    await page.route('https://telegram.org/**',r=>r.abort());
    if(mode==='fallback')await page.route('**/ocr/det.onnx',r=>r.abort());
    const files:string[]=[];
    page.on('request',r=>files.push(r.url().split('/').pop()!));
    await page.goto('/');
    const result=await page.evaluate(async mode=>{
      const path='/apps/web/src/ocr.ts';
      const {makeReader,readPrintedPage}=await import(path);
      const reader=await makeReader();
      const c=document.createElement('canvas');
      c.width=900;c.height=650;
      const g=c.getContext('2d')!;
      const paper=g.createLinearGradient(0,0,850,0);
      paper.addColorStop(0,'#bdbdb7');paper.addColorStop(1,'#fafaf5');
      g.fillStyle=mode==='faint'?'white':paper;g.fillRect(0,0,c.width,c.height);
      g.rotate(.045);
      g.font=mode==='auto'?'17px Times New Roman':'24px Arial';
      g.fillStyle=mode==='faint'?'#d2d2d2':'#353535';
      const lines=mode==='bel'?[
        'Гісторыя Беларусі і сусветная гісторыя',
        'Францыск Скарына нарадзіўся ў Полацку.',
        'У 1517 годзе ён выдаў першую кнігу ў Празе.',
      ]:[
        'Первое упоминание Полоцка в летописи относится к 862 году.',
        'Франциск Скорина начал печатать книги в Праге в 1517 году.',
        'Важную роль в жизни города играло вече.',
        'В 1569 году в Люблине была заключена уния.',
      ];
      lines.forEach((s,i)=>g.fillText(s,70,120+36*i));
      try{return await readPrintedPage(reader,c,[],mode==='fallback'||mode==='faint'?'rus':mode);}
      finally{reader.terminate();}
    },mode);
    if(mode==='auto'||mode==='faint'){
      expect(files).toEqual(expect.arrayContaining(['rec.onnx','det.onnx']));
      expect(files).not.toContain('worker.js');
      expect(result.boxes).toHaveLength(4);
    }else expect(files).toContain('worker.js');
    for(const word of mode==='bel'?['Беларусі','ў','1517','кнігу']:['Полоцка','862','Скорина','1517','Люблине','1569']){
      expect(result.text).toContain(word);
    }
  });
}
