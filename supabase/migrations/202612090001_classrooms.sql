set search_path = historia, pg_catalog;

insert into roles values ('TEACHER');
alter table users add column username text, add column display_name text, add column last_seen_at timestamptz;
create table classrooms (
  id uuid primary key default gen_random_uuid(),
  teacher_id bigint not null references users on delete cascade,
  grade int not null check (grade in (10,11)),
  invite uuid not null unique default gen_random_uuid(),
  unique (teacher_id,grade)
);
create table classroom_students (
  classroom uuid not null references classrooms on delete cascade,
  student_id bigint not null references users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  joined_at timestamptz not null default now(),
  primary key (classroom,student_id)
);
create index classroom_students_user on classroom_students(student_id);
alter table classrooms enable row level security;
alter table classroom_students enable row level security;

create function classroom_action(uid bigint, user_role text, action text, input jsonb)
returns jsonb language plpgsql set search_path=historia,pg_catalog,pg_temp as $$
declare room classrooms; target bigint; result jsonb;
begin
  if action like 'admin.%' and user_role<>'OWNER' then return '{"error":"forbidden"}'; end if;
  if action like 'teacher.%' and user_role<>'TEACHER' then return '{"error":"forbidden"}'; end if;
  if action like 'student.%' and user_role<>'STUDENT' then return '{"error":"forbidden"}'; end if;
  case action
    when 'admin.people' then
      select coalesce(jsonb_agg(to_jsonb(p) order by p.last_seen_at desc nulls last,p.id),'[]') into result
      from (
        select u.id::text,u.username,u.display_name,u.created_at,u.last_seen_at,
          exists(select from user_roles ur where ur.user_id=u.id and ur.role='TEACHER') teacher,
          u.id=uid developer
        from users u
        where coalesce(input->>'search','')='' or u.id::text=input->>'search'
          or (ltrim(input->>'search','@')<>'' and strpos(lower(coalesce(u.username,'')),lower(ltrim(input->>'search','@')))>0)
          or strpos(lower(coalesce(u.display_name,'')),lower(input->>'search'))>0
        order by u.last_seen_at desc nulls last,u.id limit 50 offset coalesce((input->>'offset')::int,0)
      ) p;
      return result;
    when 'admin.teacher' then
      target:=(input->>'id')::bigint;
      if target=uid or not exists(select from users where id=target) then return '{"error":"invalid"}'; end if;
      perform from users where id=target for update;
      if not found then return '{"error":"not_found"}'; end if;
      if (input->>'enabled')::boolean then
        insert into user_roles values(target,'TEACHER') on conflict do nothing;
      else
        delete from user_roles where user_id=target and role='TEACHER';
      end if;
      insert into audit_logs(action,detail) values(action,input - 'preview' - 'rolePreview');
    when 'teacher.groups' then
      return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'grade',c.grade,'invite',c.invite) order by c.grade)
        from classrooms c where c.teacher_id=uid),'[]');
    when 'teacher.create' then
      insert into classrooms(teacher_id,grade) values(uid,(input->>'grade')::int)
        on conflict (teacher_id,grade) do nothing;
    when 'teacher.roster' then
      select * into room from classrooms where id=(input->>'group')::uuid and teacher_id=uid;
      if not found then return '{"error":"not_found"}'; end if;
      return coalesce((select jsonb_agg(jsonb_build_object('id',m.student_id::text,'name',m.name,
        'tests',(select count(*) from test_attempts a join test_results r on r.attempt=a.id
                 where a.user_id=m.student_id and a.started_at>=m.joined_at and a.mode='test')) order by m.name,m.student_id)
        from classroom_students m where m.classroom=room.id),'[]');
    when 'teacher.results' then
      select * into room from classrooms where id=(input->>'group')::uuid and teacher_id=uid;
      if not found then return '{"error":"not_found"}'; end if;
      return coalesce((select jsonb_agg(to_jsonb(h) order by h.finished_at desc,h.id) from (
        select a.id,a.title,a.finished_at,r.correct,r.total,round(100.0*r.correct/r.total)::int percent
        from classroom_students m join test_attempts a on a.user_id=m.student_id
        join test_results r on r.attempt=a.id
        where m.classroom=room.id and m.student_id=(input->>'student')::bigint
          and a.started_at>=m.joined_at and a.mode='test'
        order by a.finished_at desc,a.id limit 30 offset coalesce((input->>'offset')::int,0)
      ) h),'[]');
    when 'teacher.review' then
      select a.user_id into target from classrooms c join classroom_students m on m.classroom=c.id
      join test_attempts a on a.user_id=m.student_id join test_results r on r.attempt=a.id
      where c.id=(input->>'group')::uuid and c.teacher_id=uid and a.id=(input->>'id')::uuid
        and a.started_at>=m.joined_at and a.mode='test';
      if not found then return '{"error":"not_found"}'; end if;
      return attempt_state(target,(input->>'id')::uuid);
    when 'teacher.remove' then
      delete from classroom_students m using classrooms c
        where c.teacher_id=uid and c.id=(input->>'group')::uuid and c.id=m.classroom and m.student_id=(input->>'student')::bigint;
    when 'teacher.rotate' then
      update classrooms set invite=gen_random_uuid() where teacher_id=uid and id=(input->>'group')::uuid;
    when 'student.invite', 'student.join' then
      select c.* into room from classrooms c where c.invite=(input->>'invite')::uuid and c.teacher_id<>uid
        and exists(select from user_roles ur where ur.user_id=c.teacher_id and ur.role='TEACHER')
        for share;
      if not found then return '{"error":"not_found"}'; end if;
      if action='student.join' then
        insert into classroom_students(classroom,student_id,name) values(room.id,uid,btrim(input->>'name'))
          on conflict (classroom,student_id) do update set name=excluded.name;
      end if;
      return jsonb_build_object('id',room.id,'grade',room.grade,
        'teacher',(select coalesce(display_name,username,'Учитель') from users where id=room.teacher_id));
    when 'student.leave' then
      delete from classroom_students where classroom=(input->>'group')::uuid and student_id=uid;
    else return '{"error":"invalid"}';
  end case;
  return '{"ok":true}';
end $$;

revoke all on function classroom_action(bigint,text,text,jsonb) from public, anon, authenticated;


create or replace function public.historia_api(uid bigint, owner_access boolean, action text, input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=historia,pg_catalog,pg_temp as $$
declare aid uuid; count_value int; body jsonb; editable boolean; effective_role text;
begin
  if uid is null or uid<=0 then return '{"error":"invalid"}'; end if;
  insert into rate_limits values(uid,now(),1)
    on conflict(user_id) do update set hits=case when rate_limits.window_at<=now()-interval '1 minute'
      then 1 else least(rate_limits.hits+1,151) end,
      window_at=case when rate_limits.window_at<=now()-interval '1 minute' then now() else rate_limits.window_at end
    returning hits into count_value;
  if count_value>150 then return '{"error":"rate_limited"}'; end if;
  perform from users where id=uid for update;
  effective_role:=case
    when owner_access and input->>'rolePreview'='teacher' then 'TEACHER'
    when owner_access and (input->>'rolePreview'='student' or coalesce((input->>'preview')::boolean,false)) then 'STUDENT'
    when owner_access then 'OWNER'
    when exists(select from user_roles where user_id=uid and role='TEACHER') then 'TEACHER'
    else 'STUDENT' end;
  if action like 'admin.%' and effective_role<>'OWNER' then return '{"error":"forbidden"}'; end if;
  editable:=effective_role='OWNER';
  if not editable and (select maintenance from app_settings)
    and action not in ('bootstrap','delete') then return '{"error":"maintenance"}'; end if;

  if action='delete' then
    if owner_access and not editable then return '{"error":"forbidden"}'; end if;
    delete from users where id=uid;
    delete from rate_limits where user_id=uid;
    return '{"ok":true}';
  end if;
  insert into users(id) values(uid) on conflict do nothing;
  insert into user_roles(user_id,role) values(uid,'STUDENT') on conflict do nothing;
  insert into user_settings(user_id) values(uid) on conflict do nothing;

  if action in ('admin.people','admin.teacher') or action like 'teacher.%' or action like 'student.%' then
    return classroom_action(uid,effective_role,action,input);
  end if;

  case action
    when 'bootstrap' then
      if input?'_telegramProfile' then
        update users set username=input->'_telegramProfile'->>'username',
          display_name=input->'_telegramProfile'->>'name',last_seen_at=now() where id=uid;
      end if;
      select id into aid from test_attempts where user_id=uid and finished_at is null;
      return jsonb_build_object('role',effective_role,'developer',owner_access,
        'telegramId',uid::text,
        'groups',case when effective_role='STUDENT' then coalesce((
          select jsonb_agg(jsonb_build_object('id',c.id,'grade',c.grade,'name',m.name) order by c.grade)
          from classroom_students m join classrooms c on c.id=m.classroom
          join user_roles ur on ur.user_id=c.teacher_id and ur.role='TEACHER'
          where m.student_id=uid),'[]') else '[]'::jsonb end,
        'settings',(select to_jsonb(s)-'user_id' from user_settings s where s.user_id=uid),
        'maintenance',(select maintenance from app_settings) and not editable,
                'active',aid, 'canDiscard',true, 'progress',progress(uid),
        'notifications',coalesce((select jsonb_agg(to_jsonb(n) order by n.id desc) from
          (select n.id,n.message from notifications n join user_settings pref on pref.user_id=n.user_id
            where n.user_id=uid and pref.notices order by n.id desc limit 5) n),'[]'),
        'announcements',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc) from
          (select id,message,created_at from announcements where visible order by created_at desc limit 4) x),'[]'));
    when 'catalog' then return catalog(false);
    when 'start' then return build_attempt(uid,input);
    when 'discard' then
      delete from test_attempts where id=(input->>'id')::uuid and user_id=uid and finished_at is null;
      select id into aid from test_attempts where user_id=uid and finished_at is null;
      return jsonb_build_object('ok',true,'active',aid);
    when 'confirm' then return confirm_answer(uid,input);
    when 'attempt' then return attempt_state(uid,(input->>'id')::uuid);
    when 'settings' then
      update user_settings set theme=coalesce(input->>'theme',theme),notices=coalesce((input->>'notices')::boolean,notices)
        where user_id=uid;
      return (select to_jsonb(s)-'user_id' from user_settings s where s.user_id=uid);
    when 'admin.overview' then
      return jsonb_build_object('catalog',catalog(true),'users',(select count(*) from users),
        'attempts',(select count(*) from test_results),'questions',(select count(*) from questions),
        'settings',(select to_jsonb(x)-'singleton' from app_settings x),
        'announcements',coalesce((select jsonb_agg(to_jsonb(n) order by created_at desc) from
          (select * from announcements order by created_at desc limit 50) n),'[]'),
        'logs',coalesce((select jsonb_agg(to_jsonb(a) order by id desc) from
          (select * from audit_logs order by id desc limit 50) a),'[]'));
    when 'admin.questions' then
      return coalesce((select jsonb_agg(to_jsonb(x) order by id) from (
        select q.id,q.paragraph,q.status,v.kind,v.difficulty,v.prompt,v.explanation,v.correct,
          (select jsonb_agg(jsonb_strip_nulls(to_jsonb(o)-'version'-'position') order by o.position)
            from question_options o where o.version=v.id) options,
          (select jsonb_agg(page order by page) from question_sources where version=v.id) pages
        from questions q join current_versions v on v.question=q.id
        where (input->>'paragraph' is null or q.paragraph=input->>'paragraph')
          and (input->>'status' is null or q.status=input->>'status')
          and (input->>'search' is null or strpos(lower(v.prompt),lower(input->>'search'))>0)
        order by q.id limit 50 offset coalesce((input->>'offset')::int,0)
      ) x),'[]');
    when 'admin.import' then
      for body in select * from jsonb_array_elements(input->'questions') loop
        perform save_question(body);
      end loop;
      count_value:=jsonb_array_length(input->'questions');
      insert into content_imports(items) values(count_value);
      body:=jsonb_build_object('items',count_value);
    when 'admin.status' then
      update questions set status=input->>'status' where id in (select jsonb_array_elements_text(input->'ids'));
      get diagnostics count_value=row_count;
      body:=jsonb_build_object('items',count_value,'status',input->>'status');
    when 'admin.content' then
      case input->>'kind'
        when 'textbook' then
          insert into textbooks(id,title,grade,part,year,subtitle,published)
          values(input->>'id',input->>'title',(input->>'grade')::int,(input->>'part')::int,(input->>'year')::int,
            input->>'subtitle',coalesce((input->>'published')::boolean,true))
          on conflict(id) do update set title=excluded.title,grade=excluded.grade,part=excluded.part,
            year=excluded.year,subtitle=excluded.subtitle,published=excluded.published;
        when 'section' then
          insert into textbook_sections values(input->>'id',input->>'textbook',input->>'number',input->>'title',(input->>'position')::int)
            on conflict(id) do update set number=excluded.number,title=excluded.title,position=excluded.position
              where textbook_sections.textbook=excluded.textbook;
        when 'paragraph' then
          insert into paragraphs values(input->>'id',input->>'section',input->>'number',input->>'title',(input->>'first_page')::int,
            (input->>'last_page')::int,(input->>'position')::int,coalesce(input->>'summary',''),coalesce((input->>'published')::boolean,true))
            on conflict(id) do update set number=excluded.number,title=excluded.title,first_page=excluded.first_page,
              last_page=excluded.last_page,position=excluded.position,summary=excluded.summary,published=excluded.published
              where paragraphs.section=excluded.section
                and not exists(select from questions q join question_versions v on v.question=q.id join question_sources src on src.version=v.id
                  where q.paragraph=excluded.id and src.page not between excluded.first_page and excluded.last_page);
      end case;
      if not found then return '{"error":"invalid"}'; end if;
      body:=jsonb_build_object('id',input->>'id','kind',input->>'kind');
    when 'admin.settings' then
      update app_settings set maintenance=coalesce((input->>'maintenance')::boolean,maintenance),
        scale=case when input?'scale' then array(select x::int from jsonb_array_elements_text(input->'scale') x) else scale end;
      body:=input - 'preview' - 'rolePreview';
    when 'admin.announcement' then
      if input?'id' then
        update announcements set message=coalesce(input->>'message',message),visible=coalesce((input->>'visible')::boolean,visible)
          where id=(input->>'id')::bigint;
      else
        insert into announcements(message,visible) values(input->>'message',coalesce((input->>'visible')::boolean,true));
      end if;
      body:=jsonb_build_object('id',input->'id','visible',input->'visible');
    else return '{"error":"invalid"}';
  end case;
  insert into audit_logs(action,detail) values(action,body);
  return jsonb_build_object('ok',true,'detail',body);
end $$;
