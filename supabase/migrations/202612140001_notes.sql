set search_path = historia, pg_catalog;

create table notes (
  id uuid primary key default gen_random_uuid(),
  classroom uuid not null references classrooms on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create index notes_classroom on notes(classroom);
create table note_pages (
  id uuid primary key,
  note uuid not null references notes on delete cascade,
  position int not null,
  image bytea not null check (octet_length(image) between 4 and 270000
    and substring(image from 1 for 3)=decode('ffd8ff','hex')
    and substring(image from octet_length(image)-1)=decode('ffd9','hex')),
  unique(note,position) deferrable initially deferred
);
alter table notes enable row level security;
alter table note_pages enable row level security;
revoke all on notes,note_pages from public,anon,authenticated;

alter function classroom_action(bigint,text,text,jsonb) rename to classroom_core;
create function classroom_action(uid bigint,user_role text,action text,input jsonb)
returns jsonb language plpgsql set search_path=historia,pg_catalog,pg_temp as $$
declare room uuid; doc notes; page_id uuid; teacher boolean; pos int; delta int;
begin
  if action not like 'teacher.note%' and action not like 'student.note%' then
    return classroom_core(uid,user_role,action,input);
  end if;
  room:=(input->>'group')::uuid;
  teacher:=user_role='TEACHER' and action like 'teacher.%';
  if teacher then
    perform from classrooms where id=room and teacher_id=uid;
  elsif user_role='STUDENT' and action in ('student.notes','student.notePage') then
    perform from classroom_students m join classrooms c on c.id=m.classroom
      where c.id=room and m.student_id=uid and classroom_teacher_active(c.teacher_id,input->>'_developerId');
  else return '{"error":"forbidden"}';
  end if;
  if not found then return '{"error":"not_found"}'; end if;
  if action in ('teacher.notes','student.notes') then
    return coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'title',n.title,'published',n.published,
      'pages',coalesce((select jsonb_agg(p.id order by p.position) from note_pages p where p.note=n.id),'[]'))
      order by n.created_at desc) from notes n where n.classroom=room and (teacher or n.published)),'[]');
  end if;
  if action='teacher.noteCreate' then
    if (select count(*) from notes where classroom=room)>=100 then return '{"error":"note_limit"}'; end if;
    insert into notes(classroom,title) values(room,btrim(input->>'title')) returning * into doc;
    return jsonb_build_object('id',doc.id,'title',doc.title,'published',false,'pages','[]'::jsonb);
  end if;
  select * into doc from notes where id=(input->>'note')::uuid and classroom=room and (teacher or published);
  if not found then return '{"error":"not_found"}'; end if;
  page_id:=(input->>'page')::uuid;
  if action in ('teacher.notePage','student.notePage') then
    return coalesce((select jsonb_build_object('image',replace(encode(image,'base64'),E'\n',''))
      from note_pages where id=page_id and note=doc.id),'{"error":"not_found"}');
  end if;
  if action='teacher.notePublish' then
    if not exists(select from note_pages where note=doc.id) then return '{"error":"invalid"}'; end if;
    update notes set published=(input->>'published')::boolean where id=doc.id;
  elsif action='teacher.noteDelete' then
    delete from notes where id=doc.id;
  elsif doc.published then return '{"error":"forbidden"}';
  elsif action='teacher.noteAdd' then
    if exists(select from note_pages where note=doc.id and id=page_id) then return '{"ok":true}'; end if;
    if (select count(*) from note_pages where note=doc.id)>=120 or
      (select count(*) from note_pages p join notes n on n.id=p.note where n.classroom=room)>=400
      then return '{"error":"note_limit"}'; end if;
    insert into note_pages(id,note,position,image)
      select page_id,doc.id,count(*)+1,decode(input->>'image','base64') from note_pages where note=doc.id;
  elsif action='teacher.noteEdit' then
    select position into pos from note_pages where note=doc.id and id=page_id;
    if not found then return '{"error":"not_found"}'; end if;
    delta:=(input->>'move')::int;
    if delta=0 then
      delete from note_pages where id=page_id;
      update note_pages set position=position-1 where note=doc.id and position>pos;
    elsif delta in (-1,1) and exists(select from note_pages where note=doc.id and position=pos+delta) then
      update note_pages set position=case when position=pos then pos+delta else pos end
        where note=doc.id and position in (pos,pos+delta);
    else return '{"error":"invalid"}'; end if;
  else return '{"error":"invalid"}';
  end if;
  return '{"ok":true}';
end $$;
revoke all on function classroom_action(bigint,text,text,jsonb) from public,anon,authenticated;
