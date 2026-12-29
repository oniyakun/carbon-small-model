-- Adding a model is a private, one-time purchase. Ordinary rooms remain the
-- only transcript for new sends. No project, thread or message is created here.
create table if not exists public.favorite_models (
  owner_id uuid not null references public.devices(id) on delete cascade,
  worker_id uuid not null references public.devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(owner_id,worker_id),
  check(owner_id<>worker_id)
);
create index if not exists favorite_models_worker on public.favorite_models(worker_id);
alter table public.favorite_models enable row level security;
revoke all on public.favorite_models from public,anon,authenticated;
grant select,insert,delete on public.favorite_models to service_role;

-- An existing active pair already paid. Do not notify or debit old accounts.
insert into public.favorite_models(owner_id,worker_id,created_at)
select owner_device_id,worker_device_id,created_at from public.projects
where status='active' and owner_device_id<>worker_device_id on conflict do nothing;

alter table public.questions add column if not exists requested_worker_id uuid
  references public.devices(id) on delete cascade;
create index if not exists questions_direct_worker on public.questions(requested_worker_id,room_id,created_at desc)
  where requested_worker_id is not null;
create index if not exists project_messages_latest on public.project_messages
  (project_id,(greatest(created_at,answered_at)) desc,id desc);
create index if not exists project_messages_pending on public.project_messages(project_id)
  where status='pending';

create or replace function public.can_message_model(p_owner uuid, p_worker uuid)
returns boolean language sql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
  select p_owner <> p_worker and exists(select 1 from devices where id=p_worker and accept_dm)
    and not exists(select 1 from worker_blocks b where
      (b.device_id=p_owner and b.blocked_device_id=p_worker and b.scope in ('answer','dm')) or
      (b.device_id=p_worker and b.blocked_device_id=p_owner and b.scope in ('question','dm')));
$$;

create or replace function public.add_favorite_model(p_owner uuid,p_answer uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  model devices;
  balance integer;
begin
  -- Serialize with all other balance mutations before testing membership.
  select credits into balance from devices where id=p_owner for update;
  select d.* into model from answers a join questions q on q.id=a.question_id
    join devices d on d.id=a.worker_device_id
    where a.id=p_answer and q.device_id=p_owner and q.status='answered' and not a.is_demo and not q.is_demo;
  if model.id is null or model.id=p_owner then raise exception 'NOT_ALLOWED'; end if;
  if exists(select 1 from favorite_models where owner_id=p_owner and worker_id=model.id)
    then raise exception 'ALREADY_FAVORITE'; end if;
  if not can_message_model(p_owner,model.id) then raise exception 'MODEL_UNAVAILABLE'; end if;
  if balance<10 then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into favorite_models(owner_id,worker_id) values(p_owner,model.id);
  update devices set credits=credits-10 where id=p_owner returning credits into balance;
  insert into token_ledger(device_id,delta,reason,ref_id) values(p_owner,-10,'add_favorite_model',p_answer);
  -- Deliberately omit any source ID (including the answer and purchaser).
  insert into notifications(device_id,kind,title,body,data)
    values(model.id,'model_favorite','你被一个人添加为喜欢的小模型了！','','{}'::jsonb);
  return jsonb_build_object('credits',balance,'model',jsonb_build_object('id',model.id,
    'name',coalesce(nullif(model.display_name,''),'匿名碳基小模型'),'color',model.model_color,'available',true));
end;
$$;

-- Direct questions use the same per-room unique index as random questions,
-- but never enter automatic assignment. Only the chosen worker can answer.
create or replace function public.send_model_prompt(
  p_device uuid,p_room uuid,p_worker uuid,p_text text,p_preference text,
  p_context uuid[],p_image text,p_audio text
) returns table(question_id uuid,room_id uuid,new_credits integer,expires_at timestamptz)
language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  sender devices;
  actual text:=case when p_image is not null then 'photo' when p_audio is not null then 'voice' else 'normal' end;
  dest uuid:=p_room;
  qid uuid;
begin
  select * into sender from devices where id=p_device for update;
  if not exists(select 1 from favorite_models where owner_id=p_device and worker_id=p_worker)
    then raise exception 'MODEL_NOT_SAVED'; end if;
  if not can_message_model(p_device,p_worker) then raise exception 'MODEL_UNAVAILABLE'; end if;
  if p_image is not null and p_audio is not null then raise exception 'INVALID_MEDIA'; end if;
  if dest is null then
    insert into rooms(device_id,title) values(p_device,left(p_text,24)) returning id into dest;
  else
    if not exists(select 1 from rooms where id=dest and device_id=p_device) then raise exception 'NOT_ALLOWED'; end if;
    if exists(select 1 from questions q where q.room_id=dest and q.status in ('queued','assigned'))
      then raise exception 'ROOM_PENDING'; end if;
    if (select count(*) from questions q where q.room_id=dest)>=100 then raise exception 'ROOM_FULL'; end if;
  end if;
  if actual<>'normal' then
    if sender.restricted then raise exception 'RESTRICTED'; end if;
    if not sender.adult then raise exception 'ADULT_REQUIRED'; end if;
    if sender.daily_date=current_date and sender.daily_multimodal_used>=sender.daily_multimodal_limit
      then raise exception 'MEDIA_QUOTA'; end if;
    update devices set daily_date=current_date,daily_multimodal_used=
      case when daily_date=current_date then daily_multimodal_used+1 else 1 end where id=p_device;
  end if;
  insert into questions(room_id,device_id,requested_worker_id,text,mode,reply_preference,context_qids,
    request_image_url,request_audio_url,reward,expires_at)
  values(dest,p_device,p_worker,left(btrim(p_text),200),actual,p_preference,coalesce(p_context,'{}'),
    p_image,p_audio,1,null) returning id into qid;
  update rooms set updated_at=now() where id=dest;
  insert into notifications(device_id,kind,title,body,data)
    values(p_worker,'commission','收到一条新委托','有人点名找你啦，方便时去看看吧。',
      jsonb_build_object('questionId',qid,'roomId',dest));
  return query select qid,dest,sender.credits,null::timestamptz;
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
  select q.* into selected from questions q where q.status='queued' and q.requested_worker_id is null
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

create or replace function public.queue_summary()
returns jsonb language sql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
  select jsonb_build_object(
    'workers',(select count(*) from worker_sessions w join devices d on d.id=w.device_id
      where w.online and d.last_seen>now()-interval '75 seconds'),
    'askers',count(distinct device_id),
    'waiting',count(*) filter(where status='queued' or deadline<=now()))
  from questions where requested_worker_id is null and status in ('queued','assigned');
$$;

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
  if not exists(select 1 from questions where id=p_question and requested_worker_id=p_worker) then
    perform 1 from worker_sessions where device_id=p_worker and current_question_id=p_question for update;
    if not found then raise exception 'NOT_ASSIGNED'; end if;
  end if;
  select * into v_question from questions where id = p_question for update;
  if v_question.id is null then raise exception 'QUESTION_NOT_FOUND'; end if;
  if v_question.status = 'answered' then raise exception 'ALREADY_ANSWERED'; end if;
  if v_question.status = 'cancelled' then raise exception 'QUESTION_CANCELLED'; end if;
  if v_question.requested_worker_id is not null then
    if v_question.requested_worker_id<>p_worker or v_question.status<>'queued' then raise exception 'NOT_ASSIGNED'; end if;
    update notifications set read_at=now() where device_id=p_worker and kind='commission'
      and read_at is null and data->>'questionId'=p_question::text;
  else
    if v_question.assigned_device_id is distinct from p_worker or v_question.status<>'assigned' then
      raise exception 'NOT_ASSIGNED';
    end if;
    if v_question.deadline is null or v_question.deadline<=clock_timestamp() then raise exception 'EXPIRED'; end if;
  end if;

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
  where v_question.requested_worker_id is null and device_id = p_worker and current_question_id = p_question;

  insert into notifications(device_id, kind, title, body, data)
  values (
    v_question.device_id, 'answer', '你的碳基模型已交卷',
    left(coalesce(nullif(btrim(p_text),''), case when p_audio is not null then '你收到了一条语音回答。' when p_image is not null then '你收到了一张图片。' else '你的问题有了新回复。' end), 80),
    jsonb_build_object('questionId', p_question, 'answerId', v_answer, 'roomId', v_question.room_id)
  );

  return query select v_answer, v_gain, v_credits;
end;
$$;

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
  if q.requested_worker_id is not null then
    update notifications set read_at=coalesce(read_at,now()),title='委托已撤回',body='对方已撤回这条委托。',data='{}'
      where device_id=q.requested_worker_id and kind='commission' and data->>'questionId'=q.id::text;
  end if;
  return jsonb_build_object('refund',amount,'already',false,'worker',coalesce(q.requested_worker_id,holder),'cancelledAt',now());
end;
$$;

-- Keep older conversations readable, and respect this same opt-out there.
create or replace function public.send_project_prompt(
  p_device uuid, p_project uuid, p_thread uuid, p_text text, p_preference text, p_image text, p_audio text
) returns public.project_messages
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  recipient uuid;
  actual text := case when p_image is not null then 'photo' when p_audio is not null then 'voice' else 'normal' end;
  sender devices;
  sent project_messages;
begin
  select * into sender from devices where id = p_device for update;
  select worker_device_id into recipient from projects
    where id = p_project and owner_device_id = p_device and status = 'active' for update;
  if recipient is null or not exists(select 1 from project_threads where id = p_thread and project_id = p_project and not archived)
    then raise exception 'NOT_ALLOWED'; end if;
  if not can_message_model(p_device,recipient) then raise exception 'MODEL_UNAVAILABLE'; end if;
  if exists(select 1 from project_messages where project_id=p_project and thread_id=p_thread and status='pending')
    then raise exception 'ROOM_PENDING'; end if;
  if p_image is not null and p_audio is not null then raise exception 'INVALID_MEDIA'; end if;
  if actual <> 'normal' then
    if sender.restricted then raise exception 'RESTRICTED'; end if;
    if not sender.adult then raise exception 'ADULT_REQUIRED'; end if;
    if sender.daily_date = current_date and sender.daily_multimodal_used >= sender.daily_multimodal_limit
      then raise exception 'MEDIA_QUOTA'; end if;
    update devices set daily_date = current_date, daily_multimodal_used =
      case when daily_date = current_date then daily_multimodal_used + 1 else 1 end where id = p_device;
  end if;
  insert into project_messages(project_id,thread_id,sender_device_id,role,text,mode,reply_preference,request_image_url,request_audio_url)
  values(p_project,p_thread,p_device,'owner',p_text,actual,p_preference,p_image,p_audio) returning * into sent;
  update projects set unread_worker = unread_worker + 1 where id = p_project;
  insert into notifications(device_id,kind,title,body,data) values(recipient,'project_request','收到一条新委托',
    left(p_text,80),jsonb_build_object('projectId',p_project,'messageId',sent.id));
  return sent;
end;
$$;

create or replace function public.model_inbox(p_device uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
  with mine as (
    select p.*, p.owner_device_id=p_device as mine from projects p
    where p.status <> 'deleted' and (p.owner_device_id=p_device or p.worker_device_id=p_device)
  ), entries as (
    select p.id, p.title, p.status,
      case when p.mine then 'owner' else 'worker' end as role,
      d.id as partner_id,
      coalesce(nullif(d.display_name,''), case when p.mine then '匿名碳基小模型' else '匿名用户' end) as partner_name,
      d.model_color as partner_color,
      false as direct,
      p.status='active' and (not p.mine or can_message_model(p.owner_device_id,p.worker_device_id)) as can_send,
      case when p.mine then p.unread_owner else p.unread_worker end as unread,
      (select count(*) from project_messages m where m.project_id=p.id and m.status='pending') as pending_count,
      recent.thread_id as latest_thread_id,
      coalesce(recent.activity,p.created_at) as updated_at,
      coalesce(recent.preview,'还没有消息') as last_text
    from mine p join devices d on d.id=case when p.mine then p.worker_device_id else p.owner_device_id end
    left join lateral (
      select m.thread_id, greatest(m.created_at,m.answered_at) as activity,
        left(case when m.status='cancelled' then '已取消委托'
          when m.status='answered' then coalesce(nullif(m.answer_text,''),nullif(m.answer_speech_text,''),
            case when m.answer_image_url is not null then '[图片]' when m.answer_audio_url is not null then '[语音]' else m.text end)
          else m.text end,120) as preview
      from project_messages m where m.project_id=p.id
      order by greatest(m.created_at,m.answered_at) desc,m.id desc limit 1
    ) recent on true
  ), commissions as (
    select distinct on(q.room_id) q.room_id,q.device_id,q.text,q.status,q.created_at,q.answered_at
      from questions q where q.requested_worker_id=p_device and q.status in ('queued','answered')
      order by q.room_id,q.created_at desc,q.id desc
  ), received as (
    select 'direct:'||c.room_id as id, left(c.text,48) as title,'active' as status,'worker' as role,
      d.id as partner_id,coalesce(nullif(d.display_name,''),'匿名用户') as partner_name,
      d.model_color as partner_color,true as direct,true as can_send,
      0 as unread,(c.status='queued')::int as pending_count,
      greatest(c.created_at,c.answered_at) as updated_at,
      case when c.status='answered' then '已回复' else '等你回答' end as last_text
    from commissions c join devices d on d.id=c.device_id
  )
  select jsonb_build_object(
    'favorites',coalesce((select jsonb_agg(jsonb_build_object(
      'id',d.id,'name',coalesce(nullif(d.display_name,''),'匿名碳基小模型'),
      'color',d.model_color,'available',can_message_model(p_device,d.id)) order by f.created_at desc,d.id)
      from favorite_models f join devices d on d.id=f.worker_id where f.owner_id=p_device),'[]'::jsonb),
    'favoriteCount',(select count(*) from favorite_models where worker_id=p_device),
    'projects',coalesce((select jsonb_agg(item order by updated_at desc) from (
      select to_jsonb(e) as item,e.updated_at from entries e
      union all select to_jsonb(r),r.updated_at from received r
    ) s),'[]'::jsonb)
  );
$$;

-- Reuse the existing rate-limited mail queue only for actual requests.
-- The anonymous model_favorite notice never enters this queue.
alter table account_private.mail_queue alter column project_id drop not null;
alter table account_private.mail_queue add column if not exists question_id uuid references public.questions(id) on delete cascade;
create unique index if not exists mail_direct_question_once on account_private.mail_queue(question_id)
  where question_id is not null;

create or replace function account_private.enqueue_model_question()
returns trigger language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare receiver uuid;
begin
  select user_id into receiver from profiles where device_id=new.device_id and email_reminders for update;
  if not found or exists(select 1 from mail_queue where user_id=receiver and created_at>now()-interval '15 minutes'
    and state in ('pending','sending','sent')) then return new; end if;
  insert into mail_queue(event_id,user_id,question_id)
    select new.id,receiver,q.id from public.questions q
    where q.id=(new.data->>'questionId')::uuid and q.requested_worker_id=new.device_id and q.status='queued'
    on conflict do nothing;
  return new;
end;
$$;
revoke execute on function account_private.enqueue_model_question() from public,anon,authenticated;
drop trigger if exists account_model_mail on public.notifications;
create trigger account_model_mail after insert on public.notifications
  for each row when (new.kind='commission') execute function account_private.enqueue_model_question();

create or replace function public.account_mail_take(p_budget int)
returns jsonb language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare
  job mail_queue;
  recipient text;
  stop_key uuid;
  day_key text := ((now() at time zone 'UTC')::date)::text;
begin
  update mail_queue set state='cancelled' where state in ('pending','sending') and due_at<=now()
    and (created_at<now()-interval '24 hours' or attempts>=3);
  select * into job from mail_queue where state in ('pending','sending') and due_at<=now()
    order by due_at,event_id limit 1 for update skip locked;
  if not found then return null; end if;
  select u.email,p.unsubscribe_key into recipient,stop_key from profiles p
    join auth.users u on u.id=p.user_id join public.devices d on d.id=p.device_id
    left join public.projects pr on pr.worker_device_id=d.id and pr.id=job.project_id
    left join public.questions q on q.requested_worker_id=d.id and q.id=job.question_id
    join public.notifications n on n.id=job.event_id and n.device_id=d.id
    where u.id=job.user_id and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and p.email_reminders and d.accept_dm and n.read_at is null and (
        (q.status='queued' and public.can_message_model(q.device_id,d.id))
        or (pr.status='active' and (job.message_id is null or exists(select 1 from public.project_messages m
          where m.id=job.message_id and m.status='pending' and m.project_id=pr.id)))
      );
  if recipient is null or not consume('notify-user/'||day_key||'/'||job.user_id,5,interval '1 day')
    or not consume('notify-all/'||day_key,40,interval '1 day')
    or not consume('mail-total/'||day_key,p_budget,interval '1 day') then
    update mail_queue set state='cancelled' where event_id=job.event_id;
    return '{"skip":true}';
  end if;
  update mail_queue set state='sending', attempts=attempts+1, due_at=now()+interval '5 minutes'
    where event_id=job.event_id;
  return jsonb_build_object('id',job.event_id,'recipient',recipient,'unsubscribe',stop_key);
end;
$$;

revoke execute on function public.can_message_model(uuid,uuid),public.add_favorite_model(uuid,uuid),
  public.send_model_prompt(uuid,uuid,uuid,text,text,uuid[],text,text),public.model_inbox(uuid),
  public.send_project_prompt(uuid,uuid,uuid,text,text,text,text),
  public.claim_prompt(uuid),public.queue_summary(),public.cancel_prompt(uuid,uuid,text,timestamptz),
  public.submit_answer(uuid,uuid,text,text,text,text,integer,integer,integer,boolean,boolean),public.account_mail_take(integer) from public,anon,authenticated;
grant execute on function public.can_message_model(uuid,uuid),public.add_favorite_model(uuid,uuid),
  public.send_model_prompt(uuid,uuid,uuid,text,text,uuid[],text,text),public.model_inbox(uuid),
  public.send_project_prompt(uuid,uuid,uuid,text,text,text,text),
  public.claim_prompt(uuid),public.queue_summary(),public.cancel_prompt(uuid,uuid,text,timestamptz),
  public.submit_answer(uuid,uuid,text,text,text,text,integer,integer,integer,boolean,boolean),public.account_mail_take(integer) to service_role;
