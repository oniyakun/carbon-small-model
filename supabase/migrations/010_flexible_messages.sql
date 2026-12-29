-- The sender's attachment, the reply preference and the format of an actual
-- reply are independent. Null preference is reserved for pre-migration rows.
alter table public.questions
  add column if not exists request_image_url text,
  add column if not exists request_audio_url text,
  add column if not exists reply_preference text check (reply_preference in ('any','normal','photo','voice','draw')),
  add column if not exists skipped_by uuid[] not null default '{}';
alter table public.project_messages
  add column if not exists request_image_url text,
  add column if not exists request_audio_url text,
  add column if not exists reply_preference text check (reply_preference in ('any','normal','photo','voice','draw'));

create or replace function public.send_prompt(
  p_device uuid, p_room uuid, p_text text, p_preference text, p_level integer,
  p_context uuid[], p_image text, p_audio text
) returns table(question_id uuid, room_id uuid, new_credits integer, expires_at timestamptz)
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  sent record;
  actual text := case when p_image is not null then 'photo' when p_audio is not null then 'voice' else 'normal' end;
  cutoff timestamptz := now() + make_interval(secs => mode_seconds('normal',p_level));
begin
  if p_image is not null and p_audio is not null then raise exception 'INVALID_MEDIA'; end if;
  if p_room is not null and not exists(select 1 from rooms where id = p_room and device_id = p_device) then
    raise exception 'NOT_ALLOWED';
  end if;
  select * into sent from create_question(p_device,p_room,p_text,actual,p_level,p_context,
    p_room is null,left(p_text,24),false);
  update questions q set expires_at = cutoff, request_image_url = p_image, request_audio_url = p_audio,
    reply_preference = p_preference where q.id = sent.question_id;
  return query select sent.question_id, sent.room_id, sent.new_credits, cutoff;
end;
$$;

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
  insert into notifications(device_id,kind,title,body,data) values(recipient,'project_request','长期项目有新请求',
    left(p_text,80),jsonb_build_object('projectId',p_project,'messageId',sent.id));
  return sent;
end;
$$;

-- The queue budget starts when a question is sent. Once claimed, expires_at
-- switches to the independent answer deadline used by submit_answer.
create or replace function public.expire_prompts()
returns void language sql security invoker set search_path = pg_catalog, public, pg_temp as $$
  update questions set status = 'expired'
    where (status = 'queued' and (expires_at <= now() or
      created_at + make_interval(secs => mode_seconds('normal',thinking_level)) <= now()))
      or (status = 'assigned' and deadline <= now());
$$;

create or replace function public.claim_prompt(p_device uuid)
returns setof public.questions language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  selected questions;
  cutoff timestamptz;
  media_allowed boolean;
begin
  select adult and not restricted into media_allowed from devices where id = p_device;
  perform 1 from worker_sessions where device_id = p_device and online and current_question_id is null for update;
  if not found then return; end if;
  select q.* into selected from questions q where q.status = 'queued'
    and q.device_id <> p_device and not (p_device = any(q.skipped_by))
    and q.expires_at > now() and q.created_at + make_interval(secs => mode_seconds('normal',q.thinking_level)) > now()
    and (media_allowed or (q.request_image_url is null and q.request_audio_url is null))
    and not exists(select 1 from worker_blocks b where b.device_id = p_device
      and b.blocked_device_id = q.device_id and b.scope in ('question','dm'))
    and not exists(select 1 from worker_blocks b where b.device_id = q.device_id
      and b.blocked_device_id = p_device and b.scope = 'answer')
    order by q.created_at, q.id limit 1 for update skip locked;
  if not found then return; end if;
  cutoff := now() + make_interval(secs => mode_seconds('normal', selected.thinking_level));
  update questions set status='assigned', assigned_device_id=p_device, assigned_at=now(),
    deadline=cutoff, expires_at=cutoff where id=selected.id returning * into selected;
  update worker_sessions set current_question_id=selected.id, last_seen=now() where device_id=p_device;
  return next selected;
end;
$$;

-- Skipping excludes just that worker. Other workers can immediately pick the
-- question up until the original cutoff. A skip never extends the wait.
create or replace function public.release_prompt(p_device uuid, p_question uuid, p_leave boolean)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  held uuid;
  owner_id uuid;
begin
  select current_question_id into held from worker_sessions where device_id=p_device for update;
  if not p_leave and held is distinct from p_question then return null; end if;
  if held is not null then
    update questions set
      status = case when created_at + make_interval(secs => mode_seconds('normal',thinking_level)) <= now()
        or deadline <= now() then 'expired' else 'queued' end,
      expires_at = created_at + make_interval(secs => mode_seconds('normal',thinking_level)),
      assigned_device_id = null, assigned_at = null, deadline = null,
      skipped_by = array_append(skipped_by,p_device), skip_until = null
    where id = held and assigned_device_id = p_device and status = 'assigned'
    returning device_id into owner_id;
  end if;
  update worker_sessions set current_question_id = null, last_seen = now(), online = online and not p_leave
    where device_id = p_device;
  return owner_id;
end;
$$;

revoke execute on function public.send_prompt(uuid,uuid,text,text,integer,uuid[],text,text),
  public.send_project_prompt(uuid,uuid,uuid,text,text,text,text),
  public.claim_prompt(uuid), public.release_prompt(uuid,uuid,boolean), public.expire_prompts()
  from public, anon, authenticated;
grant execute on function public.send_prompt(uuid,uuid,text,text,integer,uuid[],text,text),
  public.send_project_prompt(uuid,uuid,uuid,text,text,text,text),
  public.claim_prompt(uuid), public.release_prompt(uuid,uuid,boolean), public.expire_prompts()
  to service_role;

create or replace function public.create_project(
  p_owner uuid,
  p_worker uuid,
  p_question uuid,
  p_answer uuid,
  p_title text default null
)
returns table(project_id uuid, thread_id uuid, new_credits integer)
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  v_project uuid;
  v_thread uuid;
  v_credits integer;
  v_q public.questions;
  v_a public.answers;
begin
  if p_owner = p_worker then raise exception 'SELF_PROJECT'; end if;
  select credits into v_credits from devices where id = p_owner for update;
  select * into v_q from questions where id = p_question and device_id = p_owner;
  select * into v_a from answers where id = p_answer and question_id = p_question and worker_device_id = p_worker;
  if v_q.id is null or v_a.id is null then raise exception 'PROJECT_SOURCE_INVALID'; end if;

  select p.id into v_project from projects p
  where p.owner_device_id = p_owner and p.worker_device_id = p_worker and p.status = 'active';
  if v_project is null then
    if v_credits < 10 then raise exception 'INSUFFICIENT_CREDITS'; end if;
    update devices set credits = credits - 10 where id = p_owner returning credits into v_credits;
    insert into projects(owner_device_id, worker_device_id, title, seed_question_id, seed_answer_id)
    values (p_owner, p_worker, coalesce(nullif(p_title, ''), left(v_q.text, 24)), p_question, p_answer)
    returning id into v_project;
    insert into token_ledger(device_id, delta, reason, ref_id)
    values (p_owner, -10, 'create_project', v_project);
  end if;

  select pt.id into v_thread from project_threads pt
  where pt.project_id = v_project and pt.archived = false
  order by pt.created_at asc limit 1;
  if v_thread is null then
    insert into project_threads(project_id, title, created_by)
    values (v_project, '最初的对话', p_owner) returning id into v_thread;
  end if;

  if not exists (
    select 1 from project_messages pm
    where pm.project_id = v_project and pm.is_seed = true
      and pm.text = v_q.text
      and pm.answer_text is not distinct from v_a.text
      and pm.request_image_url is not distinct from v_q.request_image_url
      and pm.request_audio_url is not distinct from v_q.request_audio_url
      and pm.answer_image_url is not distinct from v_a.image_url
      and pm.answer_audio_url is not distinct from v_a.audio_url
  ) then
    insert into project_messages(
      project_id, thread_id, sender_device_id, role, text, mode, status,
      answer_text, answer_image_url, answer_audio_url, answer_speech_text,
      answer_voice_effect, answer_secs, is_seed, answered_at, request_image_url, request_audio_url, reply_preference
    ) values (
      v_project, v_thread, p_owner, 'owner', v_q.text, v_q.mode, 'answered',
      v_a.text, v_a.image_url, v_a.audio_url, v_a.speech_text,
      v_a.voice_effect, v_a.duration_secs, true, v_a.created_at, v_q.request_image_url, v_q.request_audio_url, v_q.reply_preference
    );
  end if;
  update projects set updated_at = now() where id = v_project;
  insert into notifications(device_id, kind, title, body, data)
  values (
    p_worker, 'project', '新增长期项目',
    '一位用户把你设为了长期碳基模型。',
    jsonb_build_object('projectId', v_project)
  );
  return query select v_project, v_thread, v_credits;
end;
$$;

create or replace view admin_private.turns with (security_invoker = true) as
select 'room' as source, q.room_id as conversation_id, q.id, q.mode, q.text, q.thinking_level,
  case when q.status = 'assigned' and q.deadline <= now() or q.status = 'queued' and q.expires_at <= now()
    then 'expired' else q.status end as status, q.created_at, q.device_id as owner_id,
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

notify pgrst, 'reload schema';
