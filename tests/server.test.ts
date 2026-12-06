import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { createHmac } from 'node:crypto';
import { telegramUser } from '../supabase/functions/_shared/telegram';
import { database,fixture } from './db';

const now=Date.now(), token='fixture-only';
function signed(user:number,timestamp=Math.floor(now/1000)){
  const input=new URLSearchParams({auth_date:String(timestamp),query_id:'test',user:JSON.stringify({id:user})});
  input.sort();
  const key=createHmac('sha256','WebAppData').update(token).digest();
  const hash=createHmac('sha256',key).update([...input].map(([k,v])=>k+'='+v).join('\n')).digest('hex');
  input.set('hash',hash);
  return input.toString();
}
describe('Telegram',()=>{
  it('accepts a signed user and rejects a different secret, user, age and duplicate parameter',async()=>{
    expect(await telegramUser(signed(42),token,now)).toBe(42);
    expect(await telegramUser(signed(42),'other',now)).toBeNull();
    expect(await telegramUser(signed(42).replace('42','43'),token,now)).toBeNull();
    expect(await telegramUser(signed(42,1),token,now)).toBeNull();
    expect(await telegramUser(signed(42)+'&user=43',token,now)).toBeNull();
  });
});
describe('PostgreSQL: owner, quiz and user data',()=>{
  let server:Awaited<ReturnType<typeof database>>;
  const uid=10005, paragraph='10-1-1';
  beforeAll(async()=>{server=await database();},30_000);
  afterAll(async()=>{await server?.db.close();});
  it('publishes atomically, enforces RLS and server permission, and installs all textbook metadata',async()=>{
    const s=server;
    expect((await s.api(uid,'bootstrap')).progress.tests).toBe(0);
    expect(await s.api(uid,'admin.overview')).toEqual({error:'forbidden'});
    expect((await s.api(uid,'catalog')).map((x:{id:string})=>x.id)).toEqual(['10-1','10-2','11-1','11-2']);
    await expect(s.api(uid,'admin.import',{questions:[fixture()[0],{...fixture()[1],pages:[999]}]},true)).rejects.toThrow();
    expect((await s.api(uid,'admin.overview',{},true)).questions).toBe(0);
    expect(await s.api(uid,'admin.import',{questions:fixture()},true)).toMatchObject({ok:true});
    await s.db.exec('set role anon');
    try {
      await expect(s.db.query('select * from historia.question_versions')).rejects.toThrow(/permission denied/);
      await expect(s.db.query("select public.historia_api(1,true,'admin.overview','{}')")).rejects.toThrow(/permission denied/);
    } finally {await s.db.exec('reset role');}
  });
  it('validates matching answers by option ID and rejects reused right-hand values',async()=>{
    const q={...fixture()[0],id:'match-test',kind:'match',status:'draft',correct:{'l-a':'r-a','l-b':'r-b'},
      options:[{id:'l-a',side:'left',label:'Слева 1'},{id:'l-b',side:'left',label:'Слева 2'},
        {id:'r-a',side:'right',label:'Справа 1'},{id:'r-b',side:'right',label:'Справа 2'}]};
    await expect(server.api(uid,'admin.import',{questions:[q]},true)).resolves.toMatchObject({ok:true});
    await expect(server.api(uid,'admin.import',{questions:[{...q,correct:{'l-a':'r-a','l-b':'r-a'}}]},true)).rejects.toThrow();
  });
  function answer(a:any,letter='a') {
    return a.question.options.find((option:any)=>option.label==='Вариант '+letter.toUpperCase()).id;
  }
  async function finish(user:number,a:any,choice='a'){
    for(let i=1;i<=a.size;i++){
      expect(a).toMatchObject({done:false,question:{position:i}});
      expect(a).not.toHaveProperty('result');
      expect(a.question).not.toHaveProperty('correct');
      expect(a.question).not.toHaveProperty('explanation');
      a=await server.api(user,'confirm',{id:a.id,position:i,answer:answer(a,choice)});
    }
    return a;
  }
  it('enforces disjoint numbered variants, next-only answers, resumability, and private results',async()=>{
    const s=server;
    const a=await s.api(uid,'start',{mode:'test',size:10,paragraphs:[paragraph],variant:1});
    expect(a).toMatchObject({size:10,done:false,title:expect.stringContaining('Вариант 1')});
    expect(a.question.options.every((o:any)=>/^[a-f0-9]{32}$/.test(o.id))).toBe(true);
    expect(a.question).not.toHaveProperty('option_map');
    expect(await s.api(uid+1,'attempt',{id:a.id})).toEqual({error:'not_found'});
    expect(await s.api(uid,'confirm',{id:a.id,position:2,answer:'a'})).toEqual({error:'out_of_order'});
    const concurrent=await Promise.all([
      s.api(uid,'confirm',{id:a.id,position:1,answer:answer(a)}),
      s.api(uid,'confirm',{id:a.id,position:1,answer:answer(a,'b')}),
    ]);
    expect(concurrent).toContainEqual({error:'already_confirmed'});
    expect(await s.api(uid,'confirm',{id:a.id,position:1,answer:answer(a)})).toMatchObject({question:{position:2}});
    expect(await s.api(uid,'attempt',{id:a.id})).toMatchObject({question:{position:2}});
    expect((await s.api(uid,'bootstrap')).active).toBe(a.id);
    // Revising the source question creates a new version while an open attempt retains its copy.
    const original=fixture().find(q=>q.prompt===a.question.prompt)!;
    await s.api(uid,'admin.import',{questions:[{...original,correct:'b',explanation:'Новая редакция'}]},true);
    let next=await s.api(uid,'attempt',{id:a.id});
    for(let i=2;i<=10;i++) next=await s.api(uid,'confirm',{id:a.id,position:i,answer:answer(next)});
    const first=await s.api(uid,'attempt',{id:a.id});
    expect(first.result).toMatchObject({correct:10,percent:100,grade:10});
    expect(first.result.review[0].explanation).toBe(original.explanation);
    const b=await s.api(uid,'start',{mode:'test',size:10,paragraphs:[paragraph],variant:2});
    const second=await finish(uid,b,'b');
    expect(second.result.correct).toBe(0);
    const extraUser=uid+10;
    await s.api(extraUser,'bootstrap');
    const extraReviews=[];
    for (const variant of [3,4]) {
      const next=await s.api(extraUser,'start',{mode:'test',size:10,paragraphs:[paragraph],variant});
      expect(next).toMatchObject({size:10,done:false,title:expect.stringContaining('Вариант '+variant)});
      extraReviews.push(...(await finish(extraUser,next)).result.review);
    }
    expect(new Set([...first.result.review,...second.result.review,...extraReviews].map((x:any)=>x.prompt)).size).toBe(40);
    expect(await s.api(extraUser,'start',{mode:'test',size:20,paragraphs:[paragraph],variant:3})).toEqual({error:'insufficient',available:42});
    const p=(await s.api(uid,'bootstrap')).progress;
    expect(p).toMatchObject({tests:2,answers:20,accuracy:50,streak:1,mistakes:10});
    expect(p.achievements).toContainEqual(expect.objectContaining({id:'perfect',earned:true}));
  });
  it('cancels only the caller’s unfinished attempt and leaves completed results intact',async()=>{
    const user=uid+31;
    const s=server;
    const input={mode:'test',size:10,paragraphs:[paragraph],variant:1};
    const complete=await finish(user,await s.api(user,'start',input));
    const active=await s.api(user,'start',input);
    expect(await s.api(user+1,'discard',{id:active.id})).toEqual({ok:true,active:null});
    expect(await s.api(user,'discard',{id:complete.id})).toEqual({ok:true,active:active.id});
    expect(await s.api(user,'discard',{id:active.id})).toEqual({ok:true,active:null});
    expect(await s.api(user,'discard',{id:active.id})).toEqual({ok:true,active:null});
    expect(await s.api(user,'attempt',{id:active.id})).toEqual({error:'not_found'});
    expect(await s.api(user,'attempt',{id:complete.id})).toMatchObject({done:true});
    const next=await s.api(user,'start',{...input,variant:2});
    expect(next).toMatchObject({done:false,title:expect.stringContaining('Вариант 2')});
    expect(next.id).not.toBe(active.id);
  });
  it('supports 20 questions, random option order, practice isolation and cascade deletion',async()=>{
    const s=server;
    const options=new Set<string>();
    for(const variant of [1,2]){
      const a=await s.api(uid,'start',{mode:'test',size:20,paragraphs:[paragraph],variant});
      expect(a.size).toBe(20);
      const result=await finish(uid,a);
      for(const q of result.result.review) options.add(q.options.map((x:any)=>x.label).join(''));
      expect(new Set(result.result.review.map((x:any)=>x.prompt)).size).toBe(20);
    }
    expect(options.size).toBeGreaterThan(2);
    const practice=await s.api(uid,'start',{mode:'practice',size:10});
    await finish(uid,practice);
    expect((await s.api(uid,'bootstrap')).progress.tests).toBe(4);
    expect(await s.api(uid,'delete')).toEqual({ok:true});
    expect((await s.api(uid,'bootstrap')).progress).toMatchObject({tests:0,answers:0,streak:0,mistakes:0});
  });
});
