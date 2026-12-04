import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve,dirname } from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
export const books=JSON.parse(await readFile(resolve(root,'packages/shared/catalog.json'),'utf8'));
export const pages=Object.fromEntries(books.flatMap(b=>b.sections.flatMap(s=>s.paragraphs.map(p=>[p.id,p]))));
const summaries={
  '10-1-1':'Эволюция человека, влияние климата, расселение древних людей и первые стоянки на территории Беларуси.',
  '10-1-2-3':'Развитие орудий и хозяйства, освоение металлов, миграции и изменения первобытного общества.',
  '10-2-20':'Централизация государств, сословное представительство и политическое развитие Европы в Позднем средневековье.',
  '10-2-21':'Переход к денежному оброку, развитие городского производства и различия в хозяйстве Европы и Востока.',
  '11-1-1':'Модернизация, революции и реформы XIX века, Венская система и перемены в Беларуси.',
  '11-1-2':'Переход к машинному производству, развитие транспорта и связи, урбанизация и изменения в жизни рабочих.',
  '11-2-27':'Начало войны, антигитлеровская коалиция, события в Западной Беларуси и последствия войны.',
  '11-2-28-29':'Военные и оккупационные планы нацистской Германии, основные события войны, сопротивление и вклад тыла.',
};
const sqlVal=(s)=>"'"+String(s).replaceAll("'","''")+"'";
const list=values=>values.map(sqlVal).join(',');
export function catalogSql() {
  const commands=[];
  for(const book of books) {
    commands.push(`insert into historia.textbooks(id,title,grade,part,year,subtitle) values(${list([book.id,book.title,book.grade,book.part,book.year,book.subtitle])}) on conflict do nothing;`);
    for(const [si,section] of book.sections.entries()) {
      commands.push(`insert into historia.textbook_sections values(${list([section.id,book.id,section.number,section.title,si])}) on conflict do nothing;`);
      for(const [pi,p] of section.paragraphs.entries()) {
        commands.push(`insert into historia.paragraphs(id,section,number,title,first_page,last_page,position,summary) values(${list([p.id,section.id,p.number,p.title,p.firstPage,p.lastPage,pi,summaries[p.id]||''])}) on conflict(id) do update set summary=excluded.summary where historia.paragraphs.summary='' and excluded.summary<>'';`);
      }
    }
  }
  return commands.join('\n');
}
const makeOptions=(labels,prefix='',side)=>labels.map((label,i)=>({label,id:prefix+String.fromCharCode(97+i),...(side?{side}:{})}));
export async function privateBank() {
  const directory=resolve(root,'content/private');
  const files=(await readdir(directory)).filter(x=>x.endsWith('.txt')).sort();
  if(!files.length)throw Error('Для импорта нужен локальный банк content/private/*.txt.');
  const bank=[];
  for(const file of files) {
    const paragraph=file.slice(0,-4), topic=pages[paragraph];
    if(!topic)throw Error('Неизвестный параграф '+paragraph);
    const rows=(await readFile(resolve(directory,file),'utf8')).trim().split(/\r?\n/);
    const prompts=new Set();
    rows.forEach((row,index)=>{
      const [reference,code,prompt,labels,explanation,amount,...extra]=row.split('|');
      const source=reference.split(',').map(Number);
      if(!prompt||prompts.has(prompt)||!labels||!explanation||extra.length||
        source.some(page=>!Number.isInteger(page)||page<topic.firstPage||page>topic.lastPage))
        throw Error(`${file}:${index+1} — проверьте поля и страницы`);
      prompts.add(prompt);
      const kind=({'1':'single',m:'multiple',t:'boolean',o:'order',p:'match'})[code];
      if(!kind)throw Error('Неизвестный тип '+code);
      let options,correct;
      if(code==='p'){
        const pairs=labels.split(';').map(part=>part.split('='));
        const left=makeOptions(pairs.map(p=>p[0]),'l-','left'),right=makeOptions(pairs.map(p=>p[1]),'r-','right');
        options=[...left,...right];correct=Object.fromEntries(left.map((x,i)=>[x.id,right[i].id]));
      } else if(code==='t') {
        if(!['true','false'].includes(labels))throw Error('Неверное значение для «правда или ложь»');
        options=[{id:'yes',label:'Правда'},{id:'no',label:'Ложь'}];correct=labels==='true'?'yes':'no';
      } else {
        options=makeOptions(labels.split(';'));
        const ids=options.map(x=>x.id);
        correct=code==='o'?ids:code==='m'?ids.slice(0,Number(amount)):ids[0];
      }
      bank.push({id:paragraph+'-q'+String(index+1).padStart(3,'0'),paragraph,kind,prompt,options,correct,explanation,
        status:'published',pages:source,difficulty:code==='m'||code==='o'||code==='p'?'advanced':code==='t'?'basic':'standard'});
    });
  }
  return bank;
}
export async function writeSeed() {
  const bank=await privateBank();
  const generated=resolve(root,'content/private/import.sql');
  const lines=bank.map(q=>`select historia.save_question(${sqlVal(JSON.stringify(q))}::jsonb) where not exists (select from historia.questions where id=${sqlVal(q.id)});`);
  await mkdir(dirname(generated),{recursive:true});
  await writeFile(generated,['begin;',catalogSql(),...lines,'commit;',''].join('\n'),'utf8');
  const counts = new Map();
  for (const question of bank) {
    if (question.status === 'published') {
      counts.set(question.paragraph, (counts.get(question.paragraph) ?? 0) + 1);
    }
  }
  const coverage = Object.fromEntries(Object.keys(pages)
    .filter(id => counts.has(id) || Object.hasOwn(summaries, id))
    .map(id => [id, { summary: summaries[id] ?? '', count: counts.get(id) ?? 0 }]));
  await writeFile(resolve(root,'packages/shared/coverage.json'),JSON.stringify(coverage,null,2)+'\n','utf8');
  return {generated,bank};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {generated,bank}=await writeSeed();
  console.log(`${books.length} учебника, ${Object.keys(pages).length} параграфов, ${bank.length} вопросов. SQL: ${generated}`);
}
