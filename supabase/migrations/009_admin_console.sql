-- Read-only projections for the console. Never expose device login codes or auth tokens.
create index if not exists questions_room_chronological on public.questions(room_id, created_at, id);
create index if not exists answers_chronological on public.answers(created_at);
create index if not exists questions_chronological on public.questions(created_at);
create index if not exists rooms_by_owner on public.rooms(device_id);
create index if not exists devices_by_activity on public.devices(last_seen desc);

create or replace view admin_private.people with (security_invoker = true) as
select d.id, d.display_name as name, d.credits, d.model_level, d.model_color, d.restricted,
  d.stats_answered as answered, d.stats_likes as likes, d.stats_down as dislikes,
  d.created_at, d.last_seen, coalesce(w.online and d.last_seen > now() - interval '75 seconds', false) as working
from public.devices d left join public.worker_sessions w on w.device_id = d.id;

create or replace view admin_private.turns with (security_invoker = true) as
select 'room' as source, q.room_id as conversation_id, q.id, q.mode, q.text, q.thinking_level,
  case when q.status = 'assigned' and q.deadline <= now() or q.status = 'queued' and q.expires_at <= now()
    then 'expired' else q.status end as status, q.created_at, q.device_id as owner_id,
  a.id as answer_id, a.worker_device_id as worker_id, w.display_name as worker,
  a.text as answer_text, a.speech_text, a.image_url, a.audio_url, a.blur, a.created_at as answered_at, false as seed,
  null::text as request_image_url, null::text as request_audio_url, null::text as reply_preference
from public.questions q
left join public.answers a on a.question_id = q.id
left join public.devices w on w.id = a.worker_device_id
union all
select 'project', m.thread_id, m.id, m.mode, m.text, null, m.status, m.created_at, p.owner_device_id,
  case when m.status = 'answered' then m.id end, p.worker_device_id, w.display_name,
  m.answer_text, m.answer_speech_text, m.answer_image_url, m.answer_audio_url, false, m.answered_at, m.is_seed,
  null::text, null::text, null::text
from public.project_messages m
join public.projects p on p.id = m.project_id
join public.devices w on w.id = p.worker_device_id;

create or replace view admin_private.conversations with (security_invoker = true) as
select 'room' as source, r.id, r.title, r.device_id as owner_id, d.display_name as owner,
  null::uuid as worker_id, null::text as project, null::uuid as project_id, 'active' as status,
  r.created_at, coalesce(x.last_at, r.created_at) as last_at, x.turn_count
from public.rooms r join public.devices d on d.id = r.device_id
cross join lateral (
  select count(*) as turn_count, max(greatest(q.created_at, q.answered_at)) as last_at
    from public.questions q where q.room_id = r.id
) x
union all
select 'project', t.id, t.title, p.owner_device_id, d.display_name, p.worker_device_id, p.title, p.id,
  case when t.archived then 'archived' else p.status end, t.created_at,
  coalesce(x.last_at, t.created_at), x.turn_count
from public.project_threads t join public.projects p on p.id = t.project_id
join public.devices d on d.id = p.owner_device_id
cross join lateral (
  select count(*) as turn_count, max(greatest(m.created_at, m.answered_at)) as last_at
    from public.project_messages m where m.thread_id = t.id
) x;

create or replace function admin_private.overview()
returns jsonb language sql stable security invoker set search_path = pg_catalog, admin_private, public, pg_temp as $$
  with clock as (select (now() at time zone 'Asia/Shanghai')::date as today),
  days as (select today - n as day from clock cross join generate_series(0,13) n),
  periods as (
    select day, day::timestamp at time zone 'Asia/Shanghai' as start_at,
      (day + 1)::timestamp at time zone 'Asia/Shanghai' as end_at from days
  ),
  series as (
    select day,
      (select count(*) from questions where created_at >= start_at and created_at < end_at) +
      (select count(*) from project_messages where not is_seed and created_at >= start_at and created_at < end_at) as questions,
      (select count(*) from answers where created_at >= start_at and created_at < end_at) +
      (select count(*) from project_messages where not is_seed and answered_at >= start_at and answered_at < end_at) as answers
    from periods
  ),
  pending as (select kind, count(*) as total from cases where status = 'pending' group by kind),
  recent as (select * from conversations order by last_at desc, id limit 5)
  select jsonb_build_object(
    'as_of', now(),
    'users', (select count(*) from devices),
    'new_users', (select count(*) from devices where created_at >= today::timestamp at time zone 'Asia/Shanghai'),
    'working', (select count(*) from people where working),
    'waiting', (select count(distinct device_id) from questions where status in ('queued','assigned')
      and expires_at > now() and (status <> 'assigned' or deadline > now())),
    'conversations', (select count(*) from rooms) + (select count(*) from project_threads),
    'new_conversations', (select count(*) from rooms where created_at >= today::timestamp at time zone 'Asia/Shanghai')
      + (select count(*) from project_threads where created_at >= today::timestamp at time zone 'Asia/Shanghai'),
    'series', (select jsonb_agg(s order by s.day) from series s),
    'pending', coalesce((select jsonb_object_agg(kind,total) from pending),'{}'),
    'recent', coalesce((select jsonb_agg(r order by r.last_at desc, r.id) from recent r),'[]')
  ) from clock;
$$;

create or replace function admin_private.browse(section text, args jsonb)
returns jsonb language plpgsql stable security invoker set search_path = pg_catalog, admin_private, public, pg_temp as $$
declare
  term text := lower(coalesce(args->>'search',''));
  facet text := coalesce(args->>'filter','all');
  state text := coalesce(args->>'status','all');
  person uuid := (args->>'userId')::uuid;
  skip int := greatest(0,(args->>'page')::int - 1) * 20;
  result jsonb;
begin
  if section = 'conversations' then
    with matched as (
      select c.* from conversations c
      where (facet = 'all' or c.source = facet)
        and (person is null or person in (c.owner_id, c.worker_id) or exists (
          select 1 from turns t where t.source = c.source and t.conversation_id = c.id and t.worker_id = person))
        and (term = '' or position(term in lower(concat_ws(' ',c.title,c.owner,c.project,c.id,c.project_id,c.owner_id))) > 0
          or exists (select 1 from turns t where t.source = c.source and t.conversation_id = c.id
            and position(term in lower(concat_ws(' ',t.text,t.answer_text,t.speech_text,t.worker,t.id,t.answer_id,t.worker_id))) > 0))
    ), page as (select * from matched order by last_at desc, id limit 20 offset skip)
    select jsonb_build_object('total',(select count(*) from matched),
      'items',coalesce((select jsonb_agg(p order by p.last_at desc, p.id) from page p),'[]')) into result;
  elsif section = 'users' then
    with matched as (
      select * from people
      where (facet = 'all' or (facet = 'working' and working) or (facet = 'restricted' and restricted))
        and (term = '' or position(term in lower(name)) > 0 or position(term in id::text) > 0)
    ), page as (select * from matched order by last_seen desc, id limit 20 offset skip)
    select jsonb_build_object('total',(select count(*) from matched),
      'items',coalesce((select jsonb_agg(p order by p.last_seen desc, p.id) from page p),'[]')) into result;
  elsif section = 'cases' then
    with matched as (
      select * from cases c where (facet = 'all' or c.kind = facet) and (state = 'all' or c.status = state)
        and (term = '' or position(term in lower(concat_ws(' ',c.description,c.submitter,c.user_id,c.id,c.report_id,c.review_note))) > 0)
    ), page as (select * from matched order by created_at desc, id limit 20 offset skip)
    select jsonb_build_object('total',(select count(*) from matched),
      'items',coalesce((select jsonb_agg(p order by p.created_at desc, p.id) from page p),'[]')) into result;
  elsif section = 'audit' then
    with matched as (
      select e.id, a.username, e.action, e.subject, e.subject_id, e.note, e.created_at
      from events e join accounts a on a.id = e.admin_id
      where (facet = 'all' or (facet = 'review' and e.action in ('accept','reject','restrict','restore'))
        or (facet = 'account' and e.action in ('login','logout','password'))
        or (facet = 'read' and e.action = 'view'))
        and (term = '' or position(term in lower(concat_ws(' ',e.note,a.username,e.subject_id))) > 0)
    ), page as (select * from matched order by created_at desc, id limit 20 offset skip)
    select jsonb_build_object('total',(select count(*) from matched),
      'items',coalesce((select jsonb_agg(p order by p.created_at desc, p.id) from page p),'[]')) into result;
  end if;
  return result;
end;
$$;

create or replace function admin_private.detail(section text, args jsonb)
returns jsonb language plpgsql stable security invoker set search_path = pg_catalog, admin_private, public, pg_temp as $$
declare
  item uuid := (args->>'id')::uuid;
  origin text := args->>'source';
  focus_id uuid := (args->>'focus')::uuid;
  page_num int := greatest(1,(args->>'page')::int);
  result jsonb;
begin
  if section = 'conversation' then
    if focus_id is not null then
      select coalesce((pos - 1) / 50 + 1, 1) into page_num from (
        select id, row_number() over(order by created_at, id) pos
        from turns where source = origin and conversation_id = item
      ) ranked where id = focus_id;
      page_num := coalesce(page_num, 1);
    end if;
    select jsonb_build_object('info', to_jsonb(c), 'page', page_num,
      'turns', coalesce((select jsonb_agg(t order by t.created_at, t.id) from (
        select * from turns where source = origin and conversation_id = item
        order by created_at, id limit 50 offset (page_num - 1) * 50
      ) t), '[]')) into result from conversations c where c.source = origin and c.id = item;
  elsif section = 'user' then
    select to_jsonb(d) || jsonb_build_object(
      'questions', (select count(*) from questions where device_id = item),
      'projects', (select count(*) from projects where owner_device_id = item or worker_device_id = item),
      'reports', (select count(*) from report_refs where target_user = item),
      'restriction_note', (select note from events where subject = 'user' and subject_id = item
        and action = 'restrict' and d.restricted order by created_at desc limit 1),
      'ledger', coalesce((select jsonb_agg(l order by l.created_at desc) from (
        select delta, reason, created_at from token_ledger where device_id = item order by created_at desc limit 6
      ) l), '[]')
    ) into result from people d where d.id = item;
  elsif section = 'case' then
    select jsonb_build_object(
      'item', to_jsonb(c),
      'report', to_jsonb(r),
      'target', (select jsonb_build_object('id',id,'name',name,'restricted',restricted) from people where id = r.target_user),
      'evidence', (select to_jsonb(t) from turns t where t.source = r.source and t.id = r.turn_id),
      'appeals', coalesce((select jsonb_agg(b order by b.created_at) from cases b
        where b.kind = 'appeal' and b.report_id = r.id), '[]')
    ) into result from cases c left join report_refs r on r.id = c.report_id
    where c.kind = args->>'kind' and c.id = item;
  end if;
  if result is null then raise exception 'ADMIN_NOT_FOUND'; end if;
  return result;
end;
$$;

-- One authorization point and one database round trip per console request.
-- Moderation, user notifications and the corresponding audit event commit together.
create or replace function public.admin_console(p_session text, p_action text, p_input jsonb)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, admin_private, public, pg_temp as $$
declare
  actor uuid := admin_private.authorize(p_session);
  item uuid := (p_input->>'id')::uuid;
  category text := p_input->>'kind';
  reason text := btrim(p_input->>'note');
  result jsonb;
  recipients uuid[];
  report_key uuid;
  current_decision text;
begin
  if p_action = 'session' then
    return (select jsonb_build_object('username', username) from accounts where id = actor);
  elsif p_action = 'logout' then
    delete from sessions where token_hash = p_session;
    insert into events(admin_id, action) values(actor, 'logout');
    return '{}';
  elsif p_action = 'change_password' then
    update accounts set password_digest = p_input->>'digest', changed_at = now()
      where id = actor and password_digest = p_input->>'previous';
    if not found then raise exception 'ADMIN_UNAUTHORIZED'; end if;
    delete from sessions where account_id = actor;
    insert into events(admin_id, action) values(actor, 'password');
    return '{}';
  elsif p_action = 'overview' then return admin_private.overview();
  elsif p_action in ('users','conversations','cases','audit') then
    return admin_private.browse(p_action,p_input);
  elsif p_action in ('user','conversation','case') then
    result := admin_private.detail(p_action,p_input);
    insert into events(admin_id,action,subject,subject_id)
      values(actor, 'view', coalesce(category,p_input->>'source',p_action), item);
    return result;
  end if;

  if reason is null or length(reason) not between 2 and 300 then raise exception 'ADMIN_NOTE'; end if;
  if p_action = 'review' then
    if category in ('report','appeal') then
      select report_id into report_key from cases where id = item and kind = category;
      select status into current_decision from reports where id = report_key for update;
      if current_decision is distinct from (p_input->>'reportStatus') or
          (select count(*) from appeals where report_id = report_key) is distinct from (p_input->>'appealCount')::int
        then raise exception 'ADMIN_CONFLICT'; end if;
    end if;
    recipients := admin_private.review(actor,category,item,(p_input->>'accept')::boolean,reason);
  elsif p_action = 'restriction' then
    recipients := admin_private.set_restriction(actor,item,(p_input->>'restricted')::boolean,reason);
  else raise exception 'NOT_ALLOWED'; end if;
  return jsonb_build_object('recipients', recipients);
end;
$$;

grant select on admin_private.people, admin_private.turns, admin_private.conversations to service_role;
revoke all on all tables in schema admin_private from public, anon, authenticated;
revoke execute on all functions in schema admin_private from public, anon, authenticated;
grant execute on all functions in schema admin_private to service_role;
revoke execute on function public.admin_console(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.admin_console(text,text,jsonb) to service_role;
notify pgrst, 'reload schema';
