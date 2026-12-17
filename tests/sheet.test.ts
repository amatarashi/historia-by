import {expect,it} from 'vitest';
import {wordBoxes} from '../apps/web/src/sheet';

function tsv(text:string,confidence=95,x=100,y=200,w=300,h=40,level=5){
  return [level,1,1,1,1,1,x,y,w,h,confidence,text].join('\t');
}
it.each(['Полацк','история','1917','Grodno','Скарынa','東京','أهلا'])('maps %s into page coordinates',word=>{
  expect(wordBoxes(tsv(word),1000,2000)).toEqual([[1000,1000,3000,200,word]]);
});
it.each([
  null,'',tsv(''),tsv('...'),tsv('X'.repeat(121)),tsv('А',12),
  tsv('Ошибка',99,-1),tsv('Ошибка',99,999),tsv('Дата',90,0,1999),
  tsv('Дата',90,10,20,20,1),tsv('Дата',90,10,20,45,20,4),
])('keeps untrusted or ambiguous regions as ink %#',row=>{
  expect(wordBoxes(row,1000,2000)).toEqual([]);
});
it('keeps the same geometry after rescaling',()=>{
  expect(wordBoxes(tsv('1517'),1000,2000)).toEqual(wordBoxes(tsv('1517',90,50,100,150,20),500,1000));
});
it('limits oversized recognition output without moving the original ink',()=>{
  expect(wordBoxes(Array(2000).fill(tsv('Даты')).join('\n'),1000,2000)).toHaveLength(1800);
});
