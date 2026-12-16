import { expect,it } from 'vitest';
import { database,fixture } from './db';

it('shares completed tests only with the group teacher and enforces the developer preview',async()=>{
  const {db,api}=await database();
  const developer=500,teacher=501,otherTeacher=502,student=503;
  const teacherRole={id:String(teacher),enabled:true};
  const topic='10-1-1';
  try{
    await api(teacher,'bootstrap',{_telegramProfile:{username:'teacher',name:'Марина Сергеевна'}});
    expect(await api(developer,'admin.people',{search:'@teacher'},true)).toMatchObject([
      {id:String(teacher),display_name:'Марина Сергеевна',username:'teacher',last_seen_at:expect.any(String),teacher:false},
    ]);
    expect(await api(student,'admin.people',{search:'@teacher'})).toEqual({error:'forbidden'});
    expect(await api(student,'admin.teacher',teacherRole)).toEqual({error:'forbidden'});
    expect(await api(developer,'admin.teacher',teacherRole,true)).toMatchObject({ok:true});
    expect(await api(teacher,'bootstrap',{rolePreview:'student'})).toMatchObject({role:'TEACHER',developer:false});
    expect(await api(student,'bootstrap',{rolePreview:'teacher'})).toMatchObject({role:'STUDENT',developer:false});
    expect(await api(developer,'bootstrap',{rolePreview:'teacher'},true)).toMatchObject({role:'TEACHER',developer:true});
    expect(await api(developer,'bootstrap',{rolePreview:'student'},true)).toMatchObject({role:'STUDENT',developer:true});
    expect(await api(developer,'admin.overview',{rolePreview:'student'},true)).toEqual({error:'forbidden'});
    expect(await api(developer,'teacher.groups',{rolePreview:'student'},true)).toEqual({error:'forbidden'});
    await api(developer,'teacher.create',{grade:10,rolePreview:'teacher'},true);
    const [developerGroup]=await api(developer,'teacher.groups',{rolePreview:'teacher'},true);
    const developerInvite={invite:developerGroup.invite,_developerId:String(developer)};
    expect(await api(student,'student.invite',{invite:developerGroup.invite})).toEqual({error:'not_found'});
    expect(await api(student,'student.invite',developerInvite)).toMatchObject({grade:10});
    expect(await api(student,'student.join',{...developerInvite,name:'Анна'})).toMatchObject({grade:10});
    expect(await api(student,'bootstrap',{_developerId:String(developer)})).toMatchObject({
      groups:[{id:developerGroup.id,grade:10,name:'Анна'}],
    });
    expect(await api(developer,'teacher.roster',{group:developerGroup.id,rolePreview:'teacher'},true)).toMatchObject([{name:'Анна'}]);
    await api(student,'student.leave',{group:developerGroup.id});
    await api(otherTeacher,'bootstrap');
    await api(developer,'admin.teacher',{id:String(otherTeacher),enabled:true},true);
    await api(developer,'admin.import',{questions:fixture()},true);

    await api(teacher,'teacher.create',{grade:11});
    await api(teacher,'teacher.create',{grade:11});
    const groups=await api(teacher,'teacher.groups');
    expect(groups).toHaveLength(1);
    const {id:group,invite}=groups[0];
    expect(await api(otherTeacher,'teacher.roster',{group})).toEqual({error:'not_found'});
    expect(await api(student,'student.invite',{invite})).toMatchObject({grade:11,teacher:'Марина Сергеевна'});
    await api(student,'student.join',{invite,name:'Анна'});
    expect(await api(student,'bootstrap')).toMatchObject({role:'STUDENT',groups:[{id:group,grade:11,name:'Анна'}]});
    expect(await api(teacher,'teacher.roster',{group})).toMatchObject([{id:String(student),name:'Анна',tests:0}]);

    let attempt=await api(student,'start',{mode:'test',size:10,paragraphs:[topic],variant:1});
    expect(await api(teacher,'teacher.review',{group,id:attempt.id})).toEqual({error:'not_found'});
    for(let position=1;position<=10;position++){
      const option=position===1?'B':'A';
      const {id:answer}=attempt.question.options.find((item:{label:string})=>item.label==='Вариант '+option);
      attempt=await api(student,'confirm',{id:attempt.id,position,answer});
    }
    expect(await api(teacher,'teacher.roster',{group})).toMatchObject([{tests:1}]);
    expect(await api(teacher,'teacher.results',{group,student:String(student)})).toMatchObject([{id:attempt.id,correct:9,total:10,percent:90}]);
    expect(await api(teacher,'teacher.review',{group,id:attempt.id})).toMatchObject({done:true,result:{review:[
      expect.objectContaining({accurate:false}),...Array(9).fill(expect.objectContaining({accurate:true})),
    ]}});
    expect(await api(otherTeacher,'teacher.review',{group,id:attempt.id})).toEqual({error:'not_found'});
    expect(await api(teacher,'attempt',{id:attempt.id})).toEqual({error:'not_found'});

    await api(teacher,'teacher.rotate',{group});
    expect(await api(student,'student.invite',{invite})).toEqual({error:'not_found'});
    await api(student,'student.leave',{group});
    expect(await api(teacher,'teacher.results',{group,student:String(student)})).toEqual([]);
    expect(await api(teacher,'teacher.review',{group,id:attempt.id})).toEqual({error:'not_found'});
    expect(await api(student,'attempt',{id:attempt.id})).toMatchObject({done:true});
    await api(developer,'admin.teacher',{...teacherRole,enabled:false},true);
    expect(await api(teacher,'teacher.groups')).toEqual({error:'forbidden'});
  }finally{await db.close();}
},15000);
