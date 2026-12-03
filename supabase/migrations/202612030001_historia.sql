create schema historia;
revoke all on schema historia from public, anon, authenticated;
set search_path = historia, pg_catalog;

create table roles (id text primary key);
insert into roles values ('OWNER'), ('STUDENT');
create table users (id bigint primary key, created_at timestamptz not null default now());
create table user_roles (
  user_id bigint not null references users on delete cascade, role text not null references roles,
  primary key(user_id,role), check(role<>'OWNER')
);
create table user_settings (
  user_id bigint primary key references users on delete cascade,
  theme text not null default 'auto' check (theme in ('auto', 'light', 'dark')),
  notices boolean not null default false
);
create table textbooks (
  id text primary key, title text not null, grade int not null check (grade between 10 and 11),
  part int not null check (part between 1 and 2), year int not null, subtitle text not null,
  published boolean not null default true
);
create table textbook_sections (
  id text primary key, textbook text not null references textbooks,
  number text not null, title text not null, position int not null
);
create table paragraphs (
  id text primary key, section text not null references textbook_sections,
  number text not null, title text not null, first_page int not null check(first_page>0),
  last_page int not null check(last_page>=first_page), position int not null,
  summary text not null default '', published boolean not null default true
);
create table questions (
  id text primary key, paragraph text not null references paragraphs,
  status text not null check(status in ('draft','review','verified','published','archived'))
);
create index questions_paragraph on questions (paragraph, status);
create table question_versions (
  id bigint generated always as identity primary key,
  question text not null references questions, prompt text not null,
  kind text not null check(kind in ('single','multiple','boolean','order','match')),
  difficulty text not null check(difficulty in ('basic','standard','advanced')),
  correct jsonb not null, explanation text not null, created_at timestamptz not null default now()
);
create index versions_question on question_versions (question,id desc);
create view current_versions as
  select distinct on (question) * from question_versions order by question,id desc;
create table question_options (
  version bigint not null references question_versions, id text not null,
  label text not null, side text check(side in ('left','right')), position int not null,
  primary key(version,id), unique(version,position)
);
create table question_sources (
  version bigint not null references question_versions,
  page int not null check(page>0), primary key(version,page)
);
create table test_attempts (
  id uuid primary key default gen_random_uuid(), user_id bigint not null references users on delete cascade,
  title text not null, mode text not null check(mode in ('test','practice')),
  size int not null check (size between 1 and 20), started_at timestamptz not null default now(),
  finished_at timestamptz, variant int check(variant in (1,2)), scale int[] not null, targets text[] not null
);
create unique index one_active_attempt on test_attempts(user_id) where finished_at is null;
create index attempts_history on test_attempts(user_id, finished_at desc);
create table attempt_questions (
  attempt uuid not null references test_attempts on delete cascade,
  position int not null check(position between 1 and 20),
  version bigint not null references question_versions, options jsonb not null, option_map jsonb not null,
  primary key(attempt,position), unique(attempt,version)
);
create table attempt_answers (
  attempt uuid not null, position int not null,
  answer jsonb not null, accurate boolean not null, confirmed_at timestamptz not null default now(),
  primary key(attempt,position),
  foreign key(attempt,position) references attempt_questions on delete cascade
);
create table test_results (
  attempt uuid primary key references test_attempts on delete cascade,
  correct int not null, total int not null, grade int not null, seconds int not null
);
create table achievements (id text primary key, title text not null, description text not null);
insert into achievements values
  ('first','Первое путешествие','Завершить первый тест'),
  ('perfect','Без единой ошибки','Получить 100% в тесте'),
  ('clock','Хранитель времени','Правильно ответить на задание по хронологии'),
  ('explorer','Исследователь','Пройти тесты по пяти разным параграфам'),
  ('historian','Историк','Завершить все параграфы одного учебника'),
  ('week','Неделя знаний','Завершать тесты семь дней подряд');
create table user_achievements (
  user_id bigint not null references users on delete cascade, achievement text not null references achievements,
  earned_at timestamptz not null default now(), primary key(user_id,achievement)
);
create table daily_activity (
  user_id bigint not null references users on delete cascade, day date not null, primary key(user_id,day)
);
create table announcements (
  id bigint generated always as identity primary key, message text not null,
  visible boolean not null default true, created_at timestamptz not null default now()
);
create table notifications (
  id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade,
  message text not null, created_at timestamptz not null default now()
);
create table content_imports (
  id bigint generated always as identity primary key, items int not null, created_at timestamptz not null default now()
);
create table audit_logs (
  id bigint generated always as identity primary key, action text not null, detail jsonb not null,
  created_at timestamptz not null default now()
);
create table app_settings (
  singleton boolean primary key default true check(singleton), maintenance boolean not null default false,
  scale int[] not null default array[0,10,20,30,40,50,60,70,80,90]
);
insert into app_settings default values;
create table rate_limits (
  user_id bigint primary key, window_at timestamptz not null, hits int not null
);
do $$
declare item record;
begin
  for item in select tablename from pg_tables where schemaname='historia' loop
    execute format('alter table historia.%I enable row level security', item.tablename);
  end loop;
end
$$;

create function catalog(owner_view boolean) returns jsonb language sql stable set search_path=historia,pg_catalog as $$
  select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('sections', (
    select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('paragraphs', (
      select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('count',
        (select count(*) from questions q where q.paragraph=p.id and q.status='published'))
        order by p.position), '[]'::jsonb) from paragraphs p where p.section=s.id and (owner_view or p.published)
    )) order by s.position), '[]'::jsonb) from textbook_sections s where s.textbook=b.id
  )) order by b.grade,b.part), '[]') from textbooks b where b.published or owner_view
$$;

create function opaque_answer(expected jsonb, option_map jsonb) returns jsonb
language sql immutable set search_path=pg_catalog as $$
  select case jsonb_typeof(expected)
    when 'string' then option_map->(expected#>>'{}')
    when 'array' then (select jsonb_agg(option_map->item.id order by item.n)
      from jsonb_array_elements_text(expected) with ordinality item(id,n))
    when 'object' then (select jsonb_object_agg(option_map->>pair.key,option_map->pair.value)
      from jsonb_each_text(expected) pair)
  end
$$;

create function attempt_state(uid bigint, aid uuid) returns jsonb language plpgsql stable set search_path=historia,pg_catalog as $$
declare a test_attempts; n int; payload jsonb;
begin
  select * into a from test_attempts where id=aid and user_id=uid;
  if not found then return '{"error":"not_found"}'; end if;
  if a.finished_at is not null then
    select to_jsonb(r) || jsonb_build_object('percent',round(100.0*r.correct/r.total),'finishedAt',a.finished_at,
      'previous', (select round(100.0*old.correct/old.total) from test_attempts prior join test_results old on old.attempt=prior.id
        where prior.user_id=uid and prior.targets=a.targets and prior.mode=a.mode and prior.variant is not distinct from a.variant and prior.finished_at<a.finished_at
        order by prior.finished_at desc limit 1),
      'review', (select jsonb_agg(jsonb_build_object('position',q.position,'prompt',v.prompt,'kind',v.kind,
        'options',q.options,'answer',x.answer,'accurate',x.accurate,'correct',opaque_answer(v.correct,q.option_map),'explanation',v.explanation,
        'paragraph',p.number,'book', t.grade || ' класс, часть ' || t.part,
        'pages',(select jsonb_agg(page order by page) from question_sources where version=v.id)) order by q.position)
        from attempt_questions q join attempt_answers x using(attempt,position) join question_versions v on q.version=v.id
        join questions root on root.id=v.question join paragraphs p on p.id=root.paragraph
        join textbook_sections s on s.id=p.section join textbooks t on t.id=s.textbook where q.attempt=aid))
      into payload from test_results r where r.attempt=aid;
  else
    select count(*)+1 into n from attempt_answers where attempt=aid;
    select jsonb_build_object('position',q.position,'prompt',v.prompt,'kind',v.kind,'options',q.options)
      into payload from attempt_questions q join question_versions v on q.version=v.id where q.attempt=aid and q.position=n;
  end if;
  return jsonb_build_object('id',a.id,'title',a.title,'mode',a.mode,'size',a.size,'done',a.finished_at is not null,
    case when a.finished_at is null then 'question' else 'result' end,payload);
end $$;

create function active_streak(uid bigint) returns int language sql stable set search_path=historia,pg_catalog as $$
  with ordered as (
    select day, row_number() over(order by day desc)::int n, max(day) over() latest
    from daily_activity where user_id=uid
  )
  select count(*)::int from ordered where latest >= (now() at time zone 'Europe/Minsk')::date - 1
    and day=latest-(n-1)
$$;

create function progress(uid bigint) returns jsonb language sql stable set search_path=historia,pg_catalog as $$
  with h as (
    select a.id,a.title,a.finished_at,a.targets,r.correct,r.total,round(100.0*r.correct/r.total)::int percent
    from test_attempts a join test_results r on r.attempt=a.id where a.user_id=uid and a.mode='test'
  ), topics as (
    select p.id,p.title,s.textbook,count(*)::int attempts, max(h.percent) best,round(avg(h.percent))::int average
    from h cross join lateral unnest(h.targets) target(id)
    join paragraphs p on p.id=target.id join textbook_sections s on s.id=p.section
    where cardinality(h.targets)=1 group by p.id,p.title,s.textbook
  )
  select jsonb_build_object('tests',(select count(*) from h),'answers',(select coalesce(sum(total),0) from h),
    'accuracy',(select round(100.0*sum(correct)/nullif(sum(total),0)) from h), 'streak',active_streak(uid),
    'history',(select coalesce(jsonb_agg(to_jsonb(x) order by finished_at desc),'[]') from
      (select * from h order by finished_at desc limit 60) x),
    'topics',(select coalesce(jsonb_agg(to_jsonb(topics) order by average,id),'[]') from topics),
    'achievements',(select jsonb_agg(to_jsonb(k)||jsonb_build_object('earned',g.earned_at is not null) order by k.id)
      from achievements k left join user_achievements g on g.achievement=k.id and g.user_id=uid),
    'mistakes',(select count(distinct v.question) from test_attempts a join attempt_answers x on x.attempt=a.id
      join attempt_questions aq using(attempt,position) join question_versions v on v.id=aq.version
      join questions q on q.id=v.question join paragraphs p on p.id=q.paragraph join textbook_sections s on s.id=p.section
      join textbooks b on b.id=s.textbook
      where a.user_id=uid and a.mode='test' and a.finished_at is not null and not x.accurate
        and q.status='published' and p.published and b.published))
$$;

create function valid_answer(qkind text, opts jsonb, submitted jsonb) returns boolean
language plpgsql immutable set search_path=pg_catalog as $$
declare n int; labels int; left_count int;
begin
  if qkind in ('single','boolean') then
    return jsonb_typeof(submitted)='string' and exists(select from jsonb_array_elements(opts) o where o->'id'=submitted);
  elsif qkind in ('multiple','order') then
    if jsonb_typeof(submitted) is distinct from 'array' then return false; end if;
    n:=jsonb_array_length(submitted);
    select count(distinct v) into labels from jsonb_array_elements(submitted) v
       where exists(select from jsonb_array_elements(opts) o where o->'id'=v);
    return n=labels and n>0 and (qkind='multiple' or n=jsonb_array_length(opts));
  elsif qkind='match' then
    if jsonb_typeof(submitted) is distinct from 'object' then return false; end if;
    select count(*) into left_count from jsonb_array_elements(opts) o where o->>'side'='left';
    select count(*),count(distinct pair.value) into n,labels from jsonb_each(submitted) pair
      where exists(select from jsonb_array_elements(opts) o where o->>'side'='left' and o->>'id'=pair.key)
        and exists(select from jsonb_array_elements(opts) o where o->>'side'='right' and o->'id'=pair.value);
    return n=left_count and n=labels and n=(select count(*) from jsonb_each(submitted));
  end if;
  return false;
end $$;

create function save_question(input jsonb) returns void language plpgsql set search_path=historia,pg_catalog as $$
declare v bigint; p paragraphs; answer jsonb := input->'correct'; option_count int;
begin
  select * into strict p from paragraphs where id=input->>'paragraph';
  if not coalesce(valid_answer(input->>'kind',input->'options',answer),false)
    or not exists(select from jsonb_array_elements_text(input->'pages'))
    or exists(select from jsonb_array_elements_text(input->'pages') x where x::int not between p.first_page and p.last_page)
  then raise exception 'Недопустимый ответ или страницы источника' using errcode='22023'; end if;
  option_count:=jsonb_array_length(input->'options');
  if (input->>'kind'='single' and option_count<>4)
    or (input->>'kind'='boolean' and option_count<>2)
    or (input->>'kind'='multiple' and (jsonb_array_length(answer)<2 or jsonb_array_length(answer)>=option_count))
  then raise exception 'Недопустимое количество вариантов' using errcode='22023'; end if;
  insert into questions(id,paragraph,status) values(input->>'id',p.id,input->>'status')
    on conflict(id) do update set status=excluded.status where questions.paragraph=excluded.paragraph;
  if not found then raise exception 'Перенос вопроса в другой параграф запрещён' using errcode='22023'; end if;
  insert into question_versions(question,prompt,kind,difficulty,correct,explanation)
    values(input->>'id',input->>'prompt',input->>'kind',input->>'difficulty',answer,input->>'explanation') returning id into v;
  insert into question_options(version,id,label,side,position)
    select v,e->>'id',e->>'label',e->>'side',n from jsonb_array_elements(input->'options') with ordinality x(e,n);
  insert into question_sources(version,page) select v,x::int from jsonb_array_elements_text(input->'pages') x;
end $$;

create function build_attempt(uid bigint, body jsonb) returns jsonb language plpgsql set search_path=historia,pg_catalog as $$
declare aid uuid; capacity int; desired int; chosen bigint[]; targets text[]; practice boolean; heading text; chosen_variant int;
begin
  practice:=body->>'mode'='practice';
  select id into aid from test_attempts where user_id=uid and finished_at is null;
  if found then return attempt_state(uid,aid); end if;
  select array(select distinct jsonb_array_elements_text(coalesce(body->'paragraphs','[]')) order by 1) into targets;
  if not practice and cardinality(targets)=0 then
    select coalesce(array_agg(p.id order by p.id),'{}') into targets from paragraphs p
      join textbook_sections s on s.id=p.section join textbooks t on t.id=s.textbook
      where p.published and t.published and (body->>'book' is null or t.id=body->>'book');
  end if;
  chosen_variant:=(body->>'variant')::int;
  desired:=coalesce((body->>'size')::int,10);
  if desired not in (10,20) then return '{"error":"invalid"}'; end if;
  if chosen_variant is not null then
    if practice or cardinality(targets)<>1 or chosen_variant not in (1,2) then return '{"error":"invalid"}'; end if;
    select count(*) into capacity from questions q join paragraphs p on p.id=q.paragraph
      join textbook_sections s on s.id=p.section join textbooks t on t.id=s.textbook
      where q.paragraph=targets[1] and q.status='published' and p.published and t.published;
    if capacity<desired*2 then return jsonb_build_object('error','insufficient','available',capacity); end if;
  end if;
  select array_agg(v.id order by pick.n) into chosen from (
    select v.id,row_number() over(order by (recent.question is not null), random()) n
    from current_versions v join questions q on q.id=v.question join paragraphs p on p.id=q.paragraph
    join textbook_sections s on s.id=p.section join textbooks t on t.id=s.textbook
    left join lateral (select pv.question from (
      select id from test_attempts where user_id=uid and finished_at is not null
      order by finished_at desc limit 2
    ) past join attempt_questions aq on aq.attempt=past.id join question_versions pv on pv.id=aq.version
      where pv.question=q.id limit 1) recent on true
    where q.status='published' and p.published and t.published
      and (case when practice then exists(select from test_attempts a join attempt_answers x on x.attempt=a.id
        join attempt_questions aq using(attempt,position) join question_versions pv on pv.id=aq.version
        where a.user_id=uid and a.mode='test' and a.finished_at is not null and not x.accurate and pv.question=q.id)
        else p.id=any(targets) end)
      and (chosen_variant is null or q.id in (
        select id from questions where paragraph=targets[1] and status='published'
        order by id offset (chosen_variant-1)*desired limit desired
      ))
    order by n limit desired
  ) pick join question_versions v on v.id=pick.id;
  capacity:=coalesce(cardinality(chosen),0);
  if capacity=0 or (not practice and capacity<desired) then
    return jsonb_build_object('error','insufficient','available',capacity);
  end if;
  heading:=case when practice then 'Работа над ошибками'
    when cardinality(targets)=1 then (select '§ '||number||'. '||title from paragraphs where id=targets[1])
    else 'Случайный тест' end;
  if chosen_variant is not null then heading:=heading||' · Вариант '||chosen_variant; end if;
  insert into test_attempts(user_id,title,mode,size,variant,scale,targets)
    select uid,heading,case when practice then 'practice' else 'test' end,capacity,chosen_variant,scale,targets from app_settings
    returning id into aid;
  insert into attempt_questions(attempt,position,version,options,option_map)
    select aid,n,v,snapshot.options,snapshot.option_map
    from unnest(chosen) with ordinality x(v,n)
    cross join lateral (
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',o.client_id,'label',o.label,'side',o.side))
          order by o.ordering) options,
        jsonb_object_agg(o.id,o.client_id) option_map
      from (
        select id,label,side,replace(gen_random_uuid()::text,'-','') client_id,random() ordering
        from question_options where version=v
      ) o
    ) snapshot;
  return attempt_state(uid,aid);
end $$;

create function confirm_answer(uid bigint, body jsonb) returns jsonb language plpgsql set search_path=historia,pg_catalog as $$
declare a test_attempts; old attempt_answers; n int; k text; opts jsonb; expected jsonb; submitted jsonb;
  score int; mark int; time_spent int;
begin
  select * into a from test_attempts where id=(body->>'id')::uuid and user_id=uid for update;
  if not found then return '{"error":"not_found"}'; end if;
  n:=(body->>'position')::int;
  select * into old from attempt_answers where attempt=a.id and position=n;
  submitted:=body->'answer';
  select v.kind,q.options,opaque_answer(v.correct,q.option_map) into k,opts,expected from attempt_questions q join question_versions v on v.id=q.version
    where q.attempt=a.id and q.position=n;
  if k='multiple' and jsonb_typeof(submitted)='array' then
    select coalesce(jsonb_agg(x order by x),'[]') into submitted from jsonb_array_elements(submitted) x;
  end if;
  if old.attempt is not null then
    if submitted=old.answer then return attempt_state(uid,a.id); end if;
    return '{"error":"already_confirmed"}';
  end if;
  if a.finished_at is not null or n is distinct from (select count(*)+1 from attempt_answers where attempt=a.id) then
    return '{"error":"out_of_order"}'; end if;
  if not coalesce(valid_answer(k,opts,submitted),false) then return '{"error":"invalid_answer"}'; end if;
  insert into attempt_answers(attempt,position,answer,accurate) values(a.id,n,submitted,
    case when k='multiple' then submitted @> expected and expected @> submitted else submitted=expected end);
  if n=a.size then
    select count(*) filter(where accurate) into score from attempt_answers where attempt=a.id;
    select coalesce(max(i),1) into mark from unnest(a.scale) with ordinality x(threshold,i)
      where 100*score>=threshold*a.size;
    time_spent:=greatest(0,floor(extract(epoch from now()-a.started_at)))::int;
    update test_attempts set finished_at=now() where id=a.id;
    insert into test_results values(a.id,score,a.size,mark,time_spent);
    if a.mode='test' then
      insert into daily_activity values(uid,(now() at time zone 'Europe/Minsk')::date) on conflict do nothing;
      with unlocked as (
      insert into user_achievements(user_id,achievement)
      select uid,key from (values
        ('first',true),('perfect',score=a.size),
        ('clock',exists(select from attempt_answers x join attempt_questions q using(attempt,position)
          join question_versions v on v.id=q.version where x.attempt=a.id and x.accurate and v.kind='order')),
        ('explorer',(select count(*) from jsonb_array_elements(progress(uid)->'topics'))>=5),
        ('week',active_streak(uid)>=7),
        ('historian',exists(select from textbooks b where b.published
          and exists(select from paragraphs p join textbook_sections s on s.id=p.section where s.textbook=b.id and p.published)
          and not exists(select from paragraphs p join textbook_sections s on s.id=p.section
            where s.textbook=b.id and p.published and not exists(select from test_attempts h where h.user_id=uid
              and h.mode='test' and h.finished_at is not null and h.targets=array[p.id]))))
      )       x(key,earned) where earned on conflict do nothing returning achievement
      )
      insert into notifications(user_id,message)
        select uid,'Новое достижение: '||k.title from unlocked u join achievements k on k.id=u.achievement
        where exists(select from user_settings where user_id=uid and notices);
    end if;
  end if;
  return attempt_state(uid,a.id);
end $$;
