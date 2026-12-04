alter table historia.test_attempts
  drop constraint test_attempts_variant_check,
  add constraint test_attempts_variant_check check (variant between 1 and 6);

create or replace function historia.build_attempt(uid bigint, body jsonb) returns jsonb language plpgsql set search_path=historia,pg_catalog as $$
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
    if practice or cardinality(targets)<>1 or chosen_variant not between 1 and 6 then return '{"error":"invalid"}'; end if;
    select count(*) into capacity from questions q join paragraphs p on p.id=q.paragraph
      join textbook_sections s on s.id=p.section join textbooks t on t.id=s.textbook
      where q.paragraph=targets[1] and q.status='published' and p.published and t.published;
    if capacity<desired*greatest(2,chosen_variant) then return jsonb_build_object('error','insufficient','available',capacity); end if;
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
