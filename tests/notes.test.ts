import {expect,it} from 'vitest';
import {database} from './db';
import {PageDetector} from '../apps/web/src/scan';

it('requires a stable, changed page before each automatic capture',()=>{
  const detector=new PageDetector();
  const frame=(pattern:number)=>new Uint8ClampedArray(Array.from({length:400},(_,i)=>i%8===pattern?10:230));
  for(let i=0;i<8;i++)expect(detector.sample(frame(9))).toBe(false);
  for(let i=0;i<5;i++)expect(detector.sample(frame(1))).toBe(false);
  expect(detector.sample(frame(1))).toBe(true);
  detector.mark();
  for(let i=0;i<8;i++)expect(detector.sample(frame(1))).toBe(false);
  for(let i=0;i<5;i++)expect(detector.sample(frame(5))).toBe(false);
  expect(detector.sample(frame(5))).toBe(true);
});

it('limits draft access to the owner, orders pages, and revokes group access',async()=>{
  const {db,api}=await database();
  try{
    const teacher=201,student=202,other=203;
    for(const id of [teacher,other]){
      await api(id,'bootstrap');
      await api(200,'admin.teacher',{id:String(id),enabled:true},true);
    }
    await api(teacher,'teacher.create',{grade:11});
    const [{id:group,invite}]=await api(teacher,'teacher.groups');
    await api(student,'student.join',{invite,name:'Ольга'});
    const {id:note}=await api(teacher,'teacher.noteCreate',{group,title:'Билет'});
    const first=crypto.randomUUID(),second=crypto.randomUUID();
    const image='/9j/2Q==',body={group,note,page:first};
    for(const page of [first,first,second])expect(await api(teacher,'teacher.noteAdd',{group,note,page,image})).toEqual({ok:true});
    expect(await api(other,'teacher.notePage',body)).toEqual({error:'not_found'});
    expect(await api(student,'teacher.notePage',body)).toEqual({error:'forbidden'});
    expect(await api(student,'student.notePage',body)).toEqual({error:'not_found'});
    expect(await api(student,'student.notes',{group})).toEqual([]);
    const text='Беларусь. Мінск і Полацк';
    expect(await api(other,'teacher.noteText',{...body,text})).toEqual({error:'not_found'});
    expect(await api(teacher,'teacher.noteText',{...body,text})).toEqual({ok:true});
    expect(await api(teacher,'teacher.noteText',{...body,text:'duplicate'})).toEqual({error:'not_found'});
    expect(await api(teacher,'teacher.notes',{group})).toMatchObject([{unread:[second]}]);
    await api(teacher,'teacher.noteEdit',{...body,move:1});
    await api(teacher,'teacher.notePublish',{group,note,published:true});
    expect(await api(teacher,'teacher.noteEdit',{...body,move:0})).toEqual({error:'forbidden'});
    expect(await api(student,'student.notes',{group})).toMatchObject([{pages:[second,first]}]);
    expect(await api(student,'student.notePage',body)).toEqual({image,text});
    expect(await api(teacher,'teacher.noteText',{...body,text:'edit',manual:true})).toEqual({error:'forbidden'});
    await api(student,'student.leave',{group});
    expect(await api(student,'student.notePage',body)).toEqual({error:'not_found'});
    await api(teacher,'teacher.notePublish',{group,note,published:false});
    await api(teacher,'teacher.noteEdit',{...body,move:0});
    expect(await api(teacher,'teacher.notes',{group})).toMatchObject([{pages:[second]}]);
    await api(teacher,'teacher.noteDelete',{group,note});
    expect(await api(teacher,'teacher.notes',{group})).toEqual([]);
  }finally{await db.close();}
});
