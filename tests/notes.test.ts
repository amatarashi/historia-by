import {expect,it} from 'vitest';
import {database} from './db';
import {PageDetector,glareArea} from '../apps/web/src/scan';

function sheet(paper:number,spotY=-100){
  const width=400,height=520,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const ink=y>=120&&y<140&&x%10<4&&x>30&&x<365;
    const glare=(x-200)**2+(y-spotY)**2<45**2;
    const value=glare?255:ink?32:paper;
    const offset=4*(y*width+x);
    data[offset]=data[offset+1]=data[offset+2]=value;data[offset+3]=255;
  }
  return {width,height,data};
}

it('detects local glare across printed lines without blocking white paper or a blank margin',()=>{
  expect(glareArea(sheet(232,130))).toBeGreaterThan(.0007);
  expect(glareArea(sheet(232,350))).toBe(0);
  expect(glareArea(sheet(255))).toBe(0);
  expect(glareArea(sheet(232))).toBe(0);
  const illustration=sheet(232);
  for(let y=230;y<330;y++)for(let x=80;x<320;x++){
    const p=(y*illustration.width+x)*4;
    illustration.data.fill(x>115&&x<285?255:80,p,p+3);
  }
  expect(glareArea(illustration)).toBe(0);
});

it('requires a stable, changed page before each automatic capture',()=>{
  const detector=new PageDetector();
  const frame=(pattern:number,shift=0)=>new Uint8ClampedArray(Array.from({length:64*64*4},(_,i)=>{
    const x=(i>>2)%64-shift,y=i>>8;
    const ink=pattern===1?x%9===0:pattern===5?y%8===0:false;
    return ink?10:230;
  }));
  for(let i=0;i<8;i++)expect(detector.sample(frame(9),64)).toBe(false);
  for(let i=0;i<5;i++)expect(detector.sample(frame(1),64)).toBe(false);
  expect(detector.sample(frame(1),64)).toBe(true);
  detector.mark();
  for(let i=0;i<8;i++)expect(detector.sample(frame(1,i%3),64)).toBe(false);
  for(let i=0;i<5;i++)expect(detector.sample(frame(5),64)).toBe(false);
  expect(detector.sample(frame(5),64)).toBe(true);
});

it('rearms for nearly identical print after a blank sheet with a shadow',()=>{
  const detector=new PageDetector();
  const frame=(lines:number)=>Uint8ClampedArray.from({length:64*64*4},(_,i)=>{
    const x=(i>>2)%64,y=i>>8;
    return 150+x*1.5-(y%4===0&&y<lines&&x<50?80:0);
  });
  const held=(lines:number)=>Array.from({length:6},()=>detector.sample(frame(lines),64));
  expect(held(60).at(-1)).toBe(true);
  detector.mark();
  expect(detector.sample(frame(0),64)).toBe(false);
  expect(held(56)).toEqual([false,false,false,false,false,true]);
  expect(held(0)).not.toContain(true);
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
    expect(await api(student,'student.noteRead',{group,note})).toEqual({error:'not_found'});
    expect(await api(other,'teacher.noteRead',{group,note})).toEqual({error:'not_found'});
    const text='Беларусь. Мінск і Полацк';
    expect(await api(other,'teacher.noteText',{...body,text})).toEqual({error:'not_found'});
    expect(await api(teacher,'teacher.noteText',{...body,text})).toEqual({ok:true});
    expect(await api(teacher,'teacher.noteText',{...body,text:'duplicate'})).toEqual({error:'not_found'});
    expect(await api(teacher,'teacher.notes',{group})).toMatchObject([{unread:[second]}]);
    await api(teacher,'teacher.noteEdit',{...body,move:1});
    const figures=[{x:.1,y:.3,w:.45,h:.2,at:.35,side:'left'}];
    expect(await api(other,'teacher.noteFigures',{...body,figures})).toEqual({error:'not_found'});
    expect(await api(teacher,'teacher.noteFigures',{...body,figures})).toEqual({ok:true});
    const all=[{id:second,text:null,figures:[]},{id:first,text,figures}];
    expect(await api(teacher,'teacher.noteRead',{group,note})).toEqual(all);
    await api(teacher,'teacher.notePublish',{group,note,published:true});
    expect(await api(student,'student.noteRead',{group,note})).toEqual(all);
    expect(await api(teacher,'teacher.noteEdit',{...body,move:0})).toEqual({error:'forbidden'});
    expect(await api(student,'student.notes',{group})).toMatchObject([{pages:[second,first]}]);
    expect(await api(student,'student.notePage',body)).toEqual({image,text,figures});
    expect(await api(teacher,'teacher.noteFigures',{...body,figures:[]})).toEqual({error:'forbidden'});
    expect(await api(teacher,'teacher.noteText',{...body,text:'edit',manual:true})).toEqual({error:'forbidden'});
    await api(student,'student.leave',{group});
    expect(await api(student,'student.noteRead',{group,note})).toEqual({error:'not_found'});
    expect(await api(student,'student.notePage',body)).toEqual({error:'not_found'});
    await api(teacher,'teacher.notePublish',{group,note,published:false});
    await api(teacher,'teacher.noteEdit',{...body,move:0});
    expect(await api(teacher,'teacher.notes',{group})).toMatchObject([{pages:[second]}]);
    await api(teacher,'teacher.noteDelete',{group,note});
    expect(await api(teacher,'teacher.notes',{group})).toEqual([]);
  }finally{await db.close();}
},15000);
