-- Queue lifetime and the worker's answer window are separate. Keep old
-- expired conversations as history, never silently resubmit them.
alter table public.questions alter column expires_at drop not null;
alter table public.questions alter column expires_at drop default;
alter table public.questions drop constraint if exists questions_status_check;
alter table public.questions add constraint questions_status_check
  check(status in ('queued','assigned','answered','expired','cancelled'));
alter table public.questions
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_refund int not null default 0 check(cancel_refund>=0),
  add column if not exists last_worker_id uuid references public.devices(id) on delete set null;

update public.questions set expires_at=null,deadline=null,assigned_at=null,assigned_device_id=null,skip_until=null
where status='queued' and (expires_at is not null or deadline is not null or assigned_device_id is not null or skip_until is not null);

create index if not exists questions_due_work on public.questions(deadline) where status='assigned';
create index if not exists questions_activity on public.questions(device_id, (coalesce(answered_at,created_at)) desc, id desc);
create unique index if not exists ledger_cancel_once on public.token_ledger(ref_id) where reason='question_cancel_refund';

create or replace function public.send_prompt(
  p_device uuid, p_room uuid, p_text text, p_preference text, p_level integer,
  p_context uuid[], p_image text, p_audio text
) returns table(question_id uuid, room_id uuid, new_credits integer, expires_at timestamptz)
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  sent record;
  actual text := case when p_image is not null then 'photo' when p_audio is not null then 'voice' else 'normal' end;
begin
  if p_image is not null and p_audio is not null then raise exception 'INVALID_MEDIA'; end if;
  if p_room is not null and not exists(select 1 from rooms where id = p_room and device_id = p_device) then
    raise exception 'NOT_ALLOWED';
  end if;
  select * into sent from create_question(p_device,p_room,p_text,actual,p_level,p_context,
    p_room is null,left(p_text,24),false);
  update questions q set expires_at=null, request_image_url=p_image, request_audio_url=p_audio,
    reply_preference=p_preference where q.id=sent.question_id;
  return query select sent.question_id,sent.room_id,sent.new_credits,null::timestamptz;
end;
$$;

-- Lock the worker before changing their assignment. Explicit skips stay with
-- that worker. A timeout or leaving only puts this worker on a short cooldown.
create or replace function public.release_prompt(p_device uuid,p_question uuid,p_leave boolean)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  held uuid;
  owner_id uuid;
begin
  select current_question_id into held from worker_sessions where device_id=p_device for update;
  if not p_leave and held is distinct from p_question then return null; end if;
  if held is not null then
    update questions set status='queued', expires_at=null, assigned_device_id=null, assigned_at=null, deadline=null,
      last_worker_id=p_device, skip_until=now()+interval '90 seconds',
      skipped_by=case when p_leave or deadline<=now() then skipped_by else array_append(skipped_by,p_device) end
      where id=held and assigned_device_id=p_device and status='assigned' returning device_id into owner_id;
  end if;
  update worker_sessions set current_question_id=null, last_seen=now(), online=online and not p_leave
    where device_id=p_device;
  return owner_id;
end;
$$;

-- A disconnected worker cannot strand a question. Any later visit or shift
-- can return overdue assignments to the queue, even if the asker is offline.
create or replace function public.requeue_overdue_prompts()
returns uuid[] language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  task record;
  changed uuid[] := '{}';
begin
  for task in select id,assigned_device_id,device_id from questions
    where status='assigned' and (deadline<=now() or deadline is null or assigned_device_id is null)
    order by assigned_device_id,id limit 64
  loop
    perform 1 from worker_sessions where device_id=task.assigned_device_id for update;
    update questions set status='queued',expires_at=null,assigned_at=null,assigned_device_id=null,
      deadline=null,last_worker_id=task.assigned_device_id,skip_until=now()+interval '90 seconds'
      where id=task.id and status='assigned' and assigned_device_id is not distinct from task.assigned_device_id
        and (deadline<=now() or deadline is null or assigned_device_id is null);
    if found then
      update worker_sessions set current_question_id=null where device_id=task.assigned_device_id
        and current_question_id=task.id;
      changed := changed || array[task.device_id,task.assigned_device_id];
    end if;
  end loop;
  return array_remove(changed,null);
end;
$$;

-- Compatibility for already running deployments.
create or replace function public.expire_prompts()
returns void language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
begin
  perform requeue_overdue_prompts();
end;
$$;

create or replace function public.claim_prompt(p_device uuid)
returns setof public.questions language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  selected questions;
  cutoff timestamptz;
  media_allowed boolean;
begin
  select adult and not restricted into media_allowed from devices where id=p_device;
  perform 1 from worker_sessions where device_id=p_device and online and current_question_id is null for update;
  if not found then return; end if;
  select q.* into selected from questions q where q.status='queued'
    and q.device_id<>p_device and not (p_device=any(q.skipped_by))
    and (q.last_worker_id is distinct from p_device or q.skip_until is null or q.skip_until<=now())
    and (media_allowed or (q.request_image_url is null and q.request_audio_url is null))
    and not exists(select 1 from worker_blocks b where b.device_id=p_device
      and b.blocked_device_id=q.device_id and b.scope in ('question','dm'))
    and not exists(select 1 from worker_blocks b where b.device_id=q.device_id
      and b.blocked_device_id=p_device and b.scope='answer')
    order by q.created_at,q.id limit 1 for update skip locked;
  if not found then return; end if;
  cutoff := now()+make_interval(secs=>mode_seconds('normal',selected.thinking_level));
  update questions set status='assigned',assigned_device_id=p_device,assigned_at=now(),
    deadline=cutoff,expires_at=cutoff,skip_until=null,last_worker_id=null where id=selected.id returning * into selected;
  update worker_sessions set current_question_id=selected.id,last_seen=now() where device_id=p_device;
  return next selected;
end;
$$;

-- Going on shift and claiming the oldest compatible request are atomic.
create or replace function public.sync_worker(p_device uuid,p_start boolean,p_claim boolean)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  desk worker_sessions;
  changed uuid[];
  recipient uuid;
begin
  changed := requeue_overdue_prompts();
  if p_start then
    insert into worker_sessions(device_id,online,modes)
      select id,true,case when adult and not restricted then array['normal','photo','draw','voice'] else array['normal'] end
      from devices where id=p_device
      on conflict (device_id) do update set online=true,modes=excluded.modes,last_seen=now();
  else
    insert into worker_sessions(device_id) values(p_device) on conflict(device_id) do nothing;
  end if;
  select * into desk from worker_sessions where device_id=p_device for update;
  if desk.current_question_id is not null and not exists(
    select 1 from questions where id=desk.current_question_id and assigned_device_id=p_device and status='assigned'
  ) then
    update worker_sessions set current_question_id=null where device_id=p_device returning * into desk;
  end if;
  if desk.online and p_claim and desk.current_question_id is null then
    select id,device_id into desk.current_question_id,recipient from claim_prompt(p_device);
  end if;
  return jsonb_build_object('online',desk.online,'modes',desk.modes,'current_question_id',desk.current_question_id,
    'claimed_owner',recipient,'requeued',changed);
end;
$$;

-- Both a cancellation and an answer need the same question lock. A stale
-- "refund" button must never turn into a non-refundable cancellation.
create or replace function public.cancel_prompt(
  p_device uuid,p_question uuid,p_expected text,p_assigned_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  q questions;
  holder uuid;
  amount integer:=0;
  queue_state text;
begin
  select assigned_device_id into holder from questions where id=p_question and device_id=p_device;
  if not found then raise exception 'NOT_ALLOWED'; end if;
  if holder is not null then
    perform 1 from worker_sessions where device_id=holder for update;
  end if;
  select * into q from questions where id=p_question and device_id=p_device for update;
  if not found then raise exception 'NOT_ALLOWED'; end if;
  if q.status='cancelled' then
    return jsonb_build_object('refund',q.cancel_refund,'already',true,'cancelledAt',q.cancelled_at);
  end if;
  if q.status='answered' or exists(select 1 from answers where question_id=q.id) then
    raise exception 'ALREADY_ANSWERED';
  end if;
  if q.status not in ('queued','assigned') then raise exception 'MESSAGE_UNAVAILABLE'; end if;
  queue_state := case when q.status='assigned' and q.deadline>clock_timestamp() then 'assigned' else 'queued' end;
  if queue_state is distinct from p_expected or q.assigned_device_id is distinct from holder
    or (queue_state='assigned' and (q.assigned_at is distinct from p_assigned_at or p_assigned_at is null))
    then raise exception 'PROMPT_CHANGED'; end if;
  if queue_state='queued' then
    select -delta into amount from token_ledger where ref_id=q.id and device_id=p_device
      and reason in ('ask_normal','ask_photo','ask_voice','ask_draw','ask') and delta<0 limit 1;
    amount:=coalesce(amount,0);
    if amount>0 then
      insert into token_ledger(device_id,delta,reason,ref_id) values(p_device,amount,'question_cancel_refund',q.id);
      update devices set credits=credits+amount where id=p_device;
    end if;
  end if;
  update questions set status='cancelled',cancelled_at=now(),cancel_refund=amount,
    deadline=null,assigned_device_id=null,expires_at=null,skip_until=null where id=q.id;
  if holder is not null then
    update worker_sessions set current_question_id=null where device_id=holder and current_question_id=q.id;
  end if;
  return jsonb_build_object('refund',amount,'already',false,'worker',holder,'cancelledAt',now());
end;
$$;

-- Complete answers and their durable inbox notifications in one transaction.
create or replace function public.submit_answer(
  p_worker uuid,
  p_question uuid,
  p_text text default '',
  p_image text default null,
  p_audio text default null,
  p_speech text default null,
  p_voice_effect integer default 0,
  p_duration integer default null,
  p_draw_ms integer default null,
  p_blur boolean default false,
  p_demo boolean default false
)
returns table(answer_id uuid, gained integer, new_credits integer)
language plpgsql security invoker set search_path = pg_catalog,public,pg_temp as $$
declare
  v_question public.questions;
  v_answer uuid;
  v_gain integer;
  v_credits integer;
begin
  perform 1 from worker_sessions where device_id=p_worker and current_question_id=p_question for update;
  if not found then raise exception 'NOT_ASSIGNED'; end if;
  select * into v_question from questions where id = p_question for update;
  if v_question.id is null then raise exception 'QUESTION_NOT_FOUND'; end if;
  if v_question.status = 'answered' then raise exception 'ALREADY_ANSWERED'; end if;
  if v_question.status = 'cancelled' then raise exception 'QUESTION_CANCELLED'; end if;
  if v_question.assigned_device_id is distinct from p_worker or v_question.status <> 'assigned' then
    raise exception 'NOT_ASSIGNED';
  end if;
  if v_question.deadline is null or v_question.deadline <= clock_timestamp() then raise exception 'EXPIRED'; end if;

  v_gain := greatest(1, v_question.reward);
  insert into answers(
    question_id, worker_device_id, text, image_url, audio_url, speech_text,
    voice_effect, duration_secs, draw_ms, blur, is_demo
  ) values (
    p_question, p_worker, left(coalesce(p_text, ''), 2000), p_image, p_audio, p_speech,
    greatest(0, least(7, coalesce(p_voice_effect, 0))), p_duration, p_draw_ms,
    coalesce(p_blur, false), coalesce(p_demo, false)
  ) returning id into v_answer;

  update questions
  set status = 'answered', answered_at = now()
  where id = p_question;

  update devices
  set credits = credits + v_gain,
      stats_answered = stats_answered + 1,
      stats_perf = least(99, greatest(62, 62 + (stats_answered + 1) * 3 + stats_likes * 2)),
      revealed = true,
      last_seen = now()
  where id = p_worker
  returning credits into v_credits;

  insert into token_ledger(device_id, delta, reason, ref_id)
  values (p_worker, v_gain, 'answer_' || v_question.mode, v_answer);

  update worker_sessions
  set current_question_id = null, last_seen = now()
  where device_id = p_worker and current_question_id = p_question;

  insert into notifications(device_id, kind, title, body, data)
  values (
    v_question.device_id, 'answer', '你的碳基模型已交卷',
    left(coalesce(nullif(btrim(p_text),''), case when p_audio is not null then '你收到了一条语音回答。' when p_image is not null then '你收到了一张图片。' else '你的问题有了新回复。' end), 80),
    jsonb_build_object('questionId', p_question, 'answerId', v_answer, 'roomId', v_question.room_id)
  );

  return query select v_answer, v_gain, v_credits;
end;
$$;

-- Let a reply to an old question surface even when the original question has
-- fallen outside the latest 60 prompts. Stable tie-breaking keeps pages aligned.
create or replace function public.prompt_feed(p_device uuid,p_cursor uuid)
returns setof public.questions language sql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
  select q.* from questions q
  where q.device_id=p_device and (
    p_cursor is null or (coalesce(q.answered_at,q.created_at),q.id)<(
      select coalesce(a.answered_at,a.created_at),a.id from questions a where a.device_id=p_device and a.id=p_cursor
    )
  )
  order by coalesce(q.answered_at,q.created_at) desc,q.id desc limit 61;
$$;

create or replace function public.queue_summary()
returns jsonb language sql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
  select jsonb_build_object(
    'workers',(select count(*) from worker_sessions w join devices d on d.id=w.device_id
      where w.online and d.last_seen>now()-interval '75 seconds'),
    'askers',count(distinct device_id),
    'waiting',count(*) filter(where status='queued' or deadline<=now()))
  from questions where status in ('queued','assigned');
$$;

create or replace view admin_private.turns with (security_invoker = true) as
select 'room' as source, q.room_id as conversation_id, q.id, q.mode, q.text, q.thinking_level,
  case when q.status='assigned' and q.deadline<=now() then 'queued' else q.status end as status, q.created_at, q.device_id as owner_id,
  a.id as answer_id, a.worker_device_id as worker_id, w.display_name as worker,
  a.text as answer_text, a.speech_text, a.image_url, a.audio_url, a.blur, a.created_at as answered_at, false as seed,
  q.request_image_url, q.request_audio_url, q.reply_preference
from public.questions q
left join public.answers a on a.question_id = q.id
left join public.devices w on w.id = a.worker_device_id
union all
select 'project', m.thread_id, m.id, m.mode, m.text, null, m.status, m.created_at, p.owner_device_id,
  case when m.status = 'answered' then m.id end, p.worker_device_id, w.display_name,
  m.answer_text, m.answer_speech_text, m.answer_image_url, m.answer_audio_url, false, m.answered_at, m.is_seed,
  m.request_image_url, m.request_audio_url, m.reply_preference
from public.project_messages m
join public.projects p on p.id = m.project_id
join public.devices w on w.id = p.worker_device_id;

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
    'waiting', (select count(distinct device_id) from questions where status in ('queued','assigned')),
    'conversations', (select count(*) from rooms) + (select count(*) from project_threads),
    'new_conversations', (select count(*) from rooms where created_at >= today::timestamp at time zone 'Asia/Shanghai')
      + (select count(*) from project_threads where created_at >= today::timestamp at time zone 'Asia/Shanghai'),
    'series', (select jsonb_agg(s order by s.day) from series s),
    'pending', coalesce((select jsonb_object_agg(kind,total) from pending),'{}'),
    'recent', coalesce((select jsonb_agg(r order by r.last_at desc, r.id) from recent r),'[]')
  ) from clock;
$$;

revoke execute on function public.requeue_overdue_prompts(),public.sync_worker(uuid,boolean,boolean),
  public.cancel_prompt(uuid,uuid,text,timestamptz),public.prompt_feed(uuid,uuid),public.queue_summary()
  from public,anon,authenticated;
grant execute on function public.requeue_overdue_prompts(),public.sync_worker(uuid,boolean,boolean),
  public.cancel_prompt(uuid,uuid,text,timestamptz),public.prompt_feed(uuid,uuid),public.queue_summary() to service_role;

notify pgrst, 'reload schema';
