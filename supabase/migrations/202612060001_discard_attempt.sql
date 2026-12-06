create or replace function public.historia_api(uid bigint, owner_access boolean, action text, input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=historia,pg_catalog,pg_temp as $$
declare aid uuid; count_value int; body jsonb; editable boolean;
begin
  if uid is null or uid<=0 then return '{"error":"invalid"}'; end if;
  insert into rate_limits values(uid,now(),1)
    on conflict(user_id) do update set hits=case when rate_limits.window_at<=now()-interval '1 minute'
      then 1 else least(rate_limits.hits+1,151) end,
      window_at=case when rate_limits.window_at<=now()-interval '1 minute' then now() else rate_limits.window_at end
    returning hits into count_value;
  if count_value>150 then return '{"error":"rate_limited"}'; end if;
  if action like 'admin.%' and not owner_access then return '{"error":"forbidden"}'; end if;
  editable:=owner_access and not coalesce((input->>'preview')::boolean,false);
  if not editable and (select maintenance from app_settings)
    and action not in ('bootstrap','delete') then return '{"error":"maintenance"}'; end if;

  if action='delete' then
    delete from users where id=uid;
    delete from rate_limits where user_id=uid;
    return '{"ok":true}';
  end if;
  insert into users(id) values(uid) on conflict do nothing;
  perform from users where id=uid for update;
  insert into user_roles(user_id,role) values(uid,'STUDENT') on conflict do nothing;
  insert into user_settings(user_id) values(uid) on conflict do nothing;

  case action
    when 'bootstrap' then
      select id into aid from test_attempts where user_id=uid and finished_at is null;
      return jsonb_build_object('role',case when editable then 'OWNER' else 'STUDENT' end,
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
      body:=input;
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
