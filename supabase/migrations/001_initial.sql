create extension if not exists pgcrypto;

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  auth_token text not null unique,
  display_name text not null default '',
  credits integer not null default 2 check (credits >= 0),
  mode text not null default 'normal',
  revealed boolean not null default false,
  adult boolean not null default false,
  restricted boolean not null default false,
  accept_dm boolean not null default true,
  link_global boolean not null default true,
  model_level integer not null default 0 check (model_level between 0 and 6),
  model_color integer not null default 0 check (model_color between 0 and 6),
  stats_answered integer not null default 0,
  stats_likes integer not null default 0,
  stats_down integer not null default 0,
  stats_perf integer,
  login_code text unique,
  daily_multimodal_used integer not null default 0,
  daily_multimodal_limit integer not null default 20,
  daily_date date not null default current_date,
  last_daily_bonus date,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.worker_sessions (
  device_id uuid primary key references public.devices(id) on delete cascade,
  online boolean not null default false,
  modes text[] not null default array['normal']::text[],
  current_question_id uuid,
  quiet_until timestamptz,
  last_seen timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  title text not null default '新对话',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 200),
  mode text not null default 'normal' check (mode in ('normal','photo','draw','voice','call')),
  thinking_level integer not null default 3 check (thinking_level between 1 and 5),
  context_qids uuid[] not null default '{}'::uuid[],
  status text not null default 'queued' check (status in ('queued','assigned','answered','expired')),
  assigned_device_id uuid references public.devices(id) on delete set null,
  deadline timestamptz,
  reward integer not null default 1,
  is_demo boolean not null default false,
  skip_until timestamptz,
  race boolean not null default false,
  created_at timestamptz not null default now(),
  assigned_at timestamptz,
  answered_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 minutes')
);

create index if not exists questions_status_created_idx
  on public.questions(status, created_at);
create index if not exists questions_device_created_idx
  on public.questions(device_id, created_at desc);
create index if not exists questions_worker_idx
  on public.questions(assigned_device_id, status);

create table if not exists public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null unique references public.questions(id) on delete cascade,
  worker_device_id uuid not null references public.devices(id) on delete cascade,
  text text not null default '',
  image_url text,
  audio_url text,
  speech_text text,
  voice_effect integer not null default 0 check (voice_effect between 0 and 7),
  duration_secs integer,
  draw_ms integer,
  blur boolean not null default false,
  is_demo boolean not null default false,
  super_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists answers_worker_created_idx
  on public.answers(worker_device_id, created_at desc);

create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.answers(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  value text not null check (value in ('up','down')),
  super_count integer not null default 0 check (super_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (answer_id, device_id)
);

create table if not exists public.worker_blocks (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  blocked_device_id uuid not null references public.devices(id) on delete cascade,
  scope text not null default 'answer' check (scope in ('question','answer','dm')),
  created_at timestamptz not null default now(),
  unique (device_id, blocked_device_id, scope)
);

create table if not exists public.mute_words (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  word text not null check (char_length(word) between 1 and 20),
  created_at timestamptz not null default now(),
  unique (device_id, word)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  kind text not null,
  title text not null default '',
  body text not null default '',
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_device_created_idx
  on public.notifications(device_id, created_at desc);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_device_id uuid not null references public.devices(id) on delete cascade,
  worker_device_id uuid not null references public.devices(id) on delete cascade,
  title text not null default '长期项目',
  seed_question_id uuid references public.questions(id) on delete set null,
  seed_answer_id uuid references public.answers(id) on delete set null,
  status text not null default 'active' check (status in ('active','blocked','deleted')),
  unread_owner integer not null default 0,
  unread_worker integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists projects_active_pair_idx
  on public.projects(owner_device_id, worker_device_id)
  where status = 'active';

create table if not exists public.project_threads (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null default '新对话',
  created_by uuid not null references public.devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  archived boolean not null default false
);

create table if not exists public.project_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  thread_id uuid not null references public.project_threads(id) on delete cascade,
  sender_device_id uuid not null references public.devices(id) on delete cascade,
  role text not null check (role in ('owner','worker')),
  text text not null default '',
  mode text not null default 'normal' check (mode in ('normal','photo','draw','voice')),
  status text not null default 'pending' check (status in ('pending','answered','cancelled')),
  answer_text text,
  answer_image_url text,
  answer_audio_url text,
  answer_speech_text text,
  answer_voice_effect integer not null default 0,
  answer_secs integer,
  rating text check (rating in ('up','down')),
  super_count integer not null default 0,
  is_seed boolean not null default false,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

create index if not exists project_messages_project_created_idx
  on public.project_messages(project_id, created_at);
create index if not exists project_messages_thread_created_idx
  on public.project_messages(thread_id, created_at);

create table if not exists public.call_sessions (
  question_id uuid primary key references public.questions(id) on delete cascade,
  caller_device_id uuid not null references public.devices(id) on delete cascade,
  worker_device_id uuid references public.devices(id) on delete set null,
  status text not null default 'ringing' check (status in ('ringing','accepted','connected','ended','missed')),
  started_at timestamptz not null default now(),
  connected_at timestamptz,
  ended_at timestamptz,
  duration_secs integer not null default 0
);

create table if not exists public.shares (
  id text primary key,
  question_id uuid references public.questions(id) on delete set null,
  answer_id uuid references public.answers(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  question_text text not null default '',
  answer_text text not null default '',
  image_url text,
  model_color integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_device_id uuid not null references public.devices(id) on delete cascade,
  target_type text not null check (target_type in ('question','answer','user','project_message')),
  target_id uuid not null,
  reason text not null,
  block_target boolean not null default false,
  status text not null default 'open' check (status in ('open','accepted','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.appeals (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 200),
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.token_ledger (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  delta integer not null,
  reason text not null,
  ref_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists token_ledger_device_created_idx
  on public.token_ledger(device_id, created_at desc);

create table if not exists public.ad_events (
  id uuid primary key default gen_random_uuid(),
  device_id uuid references public.devices(id) on delete set null,
  slot text not null,
  event text not null,
  created_at timestamptz not null default now()
);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists devices_touch_updated_at on public.devices;
create trigger devices_touch_updated_at
before update on public.devices
for each row execute function public.touch_updated_at();

drop trigger if exists rooms_touch_updated_at on public.rooms;
create trigger rooms_touch_updated_at
before update on public.rooms
for each row execute function public.touch_updated_at();

drop trigger if exists worker_sessions_touch_updated_at on public.worker_sessions;
create trigger worker_sessions_touch_updated_at
before update on public.worker_sessions
for each row execute function public.touch_updated_at();

drop trigger if exists projects_touch_updated_at on public.projects;
create trigger projects_touch_updated_at
before update on public.projects
for each row execute function public.touch_updated_at();

create or replace function public.mode_cost(p_mode text)
returns integer language sql immutable as $$
  select case p_mode
    when 'normal' then 1
    when 'photo' then 2
    when 'draw' then 3
    when 'voice' then 2
    when 'call' then 1
    else 1
  end;
$$;

create or replace function public.mode_seconds(p_mode text, p_level integer)
returns integer language sql immutable as $$
  select case
    when p_mode = 'draw' then (array[180,210,240,300,360])[greatest(1, least(5, p_level))]
    else (array[30,45,60,75,90])[greatest(1, least(5, p_level))]
  end;
$$;

create or replace function public.create_question(
  p_device uuid,
  p_room uuid,
  p_text text,
  p_mode text,
  p_level integer,
  p_context uuid[] default '{}'::uuid[],
  p_new_room boolean default false,
  p_room_title text default '新对话',
  p_demo boolean default false
)
returns table(question_id uuid, room_id uuid, new_credits integer)
language plpgsql security definer set search_path = public as $$
declare
  v_cost integer := public.mode_cost(p_mode);
  v_credits integer;
  v_room uuid := p_room;
  v_count integer;
  v_qid uuid;
begin
  perform 1 from devices where id = p_device for update;
  select credits into v_credits from devices where id = p_device;
  if v_credits is null then
    raise exception 'DEVICE_NOT_FOUND';
  end if;
  if p_mode in ('photo','voice','call') and not (select adult from devices where id = p_device) then
    raise exception 'ADULT_REQUIRED';
  end if;
  if v_credits < v_cost then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  if p_mode in ('photo','draw','voice','call') and (select restricted from devices where id = p_device) then
    raise exception 'RESTRICTED';
  end if;

  if p_new_room or v_room is null then
    insert into rooms(device_id, title)
    values (p_device, coalesce(nullif(p_room_title, ''), '新对话'))
    returning id into v_room;
  else
    select count(*) into v_count from questions where room_id = v_room;
    if v_count >= 100 then
      raise exception 'ROOM_FULL';
    end if;
  end if;

  update devices
  set credits = credits - v_cost,
      daily_date = current_date,
      daily_multimodal_used = case
        when daily_date = current_date and p_mode in ('photo','draw','voice') then daily_multimodal_used + 1
        when daily_date <> current_date and p_mode in ('photo','draw','voice') then 1
        when daily_date <> current_date then 0
        else daily_multimodal_used
      end,
      last_seen = now()
  where id = p_device
  returning credits into v_credits;

  insert into questions(
    room_id, device_id, text, mode, thinking_level, context_qids, reward, is_demo, expires_at
  ) values (
    v_room, p_device, left(btrim(p_text), 200), p_mode, greatest(1, least(5, p_level)),
    coalesce(p_context, '{}'::uuid[]), v_cost, p_demo, now() + interval '30 minutes'
  ) returning id into v_qid;

  update rooms set updated_at = now() where id = v_room;
  insert into token_ledger(device_id, delta, reason, ref_id)
  values (p_device, -v_cost, 'ask_' || p_mode, v_qid);

  return query select v_qid, v_room, v_credits;
end;
$$;

create or replace function public.claim_next_question(
  p_device uuid,
  p_modes text[]
)
returns setof public.questions
language plpgsql security definer set search_path = public as $$
declare
  v_question public.questions;
  v_restricted boolean;
  v_online boolean;
  v_current uuid;
  v_modes text[] := array['normal'];
begin
  select restricted into v_restricted from devices where id = p_device;
  select online, current_question_id into v_online, v_current
  from worker_sessions where device_id = p_device for update;
  if v_online is not true or v_current is not null then
    return;
  end if;

  if not coalesce(v_restricted, false) then
    select coalesce(array_agg(distinct m), array['normal']::text[])
    into v_modes
    from unnest(array['normal','photo','draw','voice','call']::text[]) m
    where m = 'normal' or m = any(coalesce(p_modes, array[]::text[]));
  end if;

  select q.* into v_question
  from questions q
  where q.status = 'queued'
    and q.device_id <> p_device
    and q.mode = any(v_modes)
    and q.expires_at > now()
    and (q.skip_until is null or q.skip_until <= now())
    and not exists (
      select 1 from worker_blocks b
      where b.device_id = p_device and b.blocked_device_id = q.device_id and b.scope in ('question','dm')
    )
    and not exists (
      select 1 from worker_blocks b
      where b.device_id = q.device_id and b.blocked_device_id = p_device and b.scope = 'answer'
    )
  order by q.created_at asc
  limit 1
  for update skip locked;

  if v_question.id is null then
    return;
  end if;

  update questions
  set status = 'assigned',
      assigned_device_id = p_device,
      assigned_at = now(),
      deadline = now() + make_interval(secs => public.mode_seconds(v_question.mode, v_question.thinking_level))
  where id = v_question.id
  returning * into v_question;

  update worker_sessions
  set current_question_id = v_question.id, last_seen = now()
  where device_id = p_device;

  return next v_question;
end;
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
language plpgsql security definer set search_path = public as $$
declare
  v_question public.questions;
  v_answer uuid;
  v_gain integer;
  v_credits integer;
begin
  select * into v_question from questions where id = p_question for update;
  if v_question.id is null then raise exception 'QUESTION_NOT_FOUND'; end if;
  if v_question.status = 'answered' then raise exception 'ALREADY_ANSWERED'; end if;
  if v_question.status = 'expired' or v_question.expires_at <= now() then
    update questions set status = 'expired' where id = p_question;
    raise exception 'EXPIRED';
  end if;
  if not p_demo and (v_question.assigned_device_id is distinct from p_worker or v_question.status <> 'assigned') then
    raise exception 'NOT_ASSIGNED';
  end if;
  if not p_demo and v_question.deadline is not null and v_question.deadline + interval '20 seconds' < now() then
    update questions set status = 'expired' where id = p_question;
    raise exception 'EXPIRED';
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
  where device_id = p_worker;

  insert into notifications(device_id, kind, title, body, data)
  values (
    v_question.device_id, 'answer', '你的碳基模型已交卷',
    left(coalesce(p_text, '模型发来了一份多模态输出'), 80),
    jsonb_build_object('questionId', p_question, 'answerId', v_answer)
  );

  return query select v_answer, v_gain, v_credits;
end;
$$;

create or replace function public.rate_answer(
  p_device uuid,
  p_answer uuid,
  p_value text
)
returns table(up_count integer, down_count integer, my_value text)
language plpgsql security definer set search_path = public as $$
declare
  v_worker uuid;
  v_old text;
begin
  if p_value not in ('up','down','none') then raise exception 'INVALID_RATING'; end if;
  select worker_device_id into v_worker from answers where id = p_answer;
  if v_worker is null then raise exception 'ANSWER_NOT_FOUND'; end if;

  select value into v_old from ratings where answer_id = p_answer and device_id = p_device;
  if p_value = 'none' then
    delete from ratings where answer_id = p_answer and device_id = p_device;
  else
    insert into ratings(answer_id, device_id, value)
    values (p_answer, p_device, p_value)
    on conflict (answer_id, device_id)
    do update set value = excluded.value, updated_at = now();
  end if;

  if v_old is distinct from p_value then
    update devices
    set stats_likes = greatest(0, stats_likes + case when p_value = 'up' then 1 when v_old = 'up' then -1 else 0 end),
        stats_down = greatest(0, stats_down + case when p_value = 'down' then 1 when v_old = 'down' then -1 else 0 end)
    where id = v_worker;
    if p_value in ('up','down') then
      insert into notifications(device_id, kind, title, body, data)
      values (
        v_worker, 'rating', case when p_value = 'up' then '收到一个赞' else '收到一个踩' end,
        case when p_value = 'up' then '你的碳基输出被认可了。' else '有人给了你的输出一个踩。' end,
        jsonb_build_object('answerId', p_answer, 'value', p_value)
      );
    end if;
  end if;

  return query
  select
    (select count(*)::int from ratings r where r.answer_id = p_answer and r.value = 'up'),
    (select count(*)::int from ratings r where r.answer_id = p_answer and r.value = 'down'),
    (select value from ratings r where r.answer_id = p_answer and r.device_id = p_device);
end;
$$;

create or replace function public.super_like(
  p_device uuid,
  p_answer uuid
)
returns table(n integer, credits integer)
language plpgsql security definer set search_path = public as $$
declare
  v_worker uuid;
  v_credits integer;
  v_super integer;
begin
  select worker_device_id into v_worker from answers where id = p_answer;
  if v_worker is null then raise exception 'ANSWER_NOT_FOUND'; end if;
  select credits into v_credits from devices where id = p_device for update;
  if v_credits < 1 then raise exception 'INSUFFICIENT_CREDITS'; end if;
  select coalesce(super_count, 0) into v_super from ratings where answer_id = p_answer and device_id = p_device;
  if v_super >= 99 then raise exception 'MAX_SUPER'; end if;

  update devices set credits = credits - 1 where id = p_device returning credits into v_credits;
  insert into ratings(answer_id, device_id, value, super_count)
  values (p_answer, p_device, 'up', 1)
  on conflict (answer_id, device_id)
  do update set value = 'up', super_count = ratings.super_count + 1, updated_at = now()
  returning super_count into v_super;

  update answers set super_count = super_count + 1 where id = p_answer;
  update devices
  set credits = credits + 1, stats_likes = stats_likes + 1
  where id = v_worker;
  insert into token_ledger(device_id, delta, reason, ref_id)
  values (p_device, -1, 'super_like_spend', p_answer),
         (v_worker, 1, 'super_like_earn', p_answer);
  insert into notifications(device_id, kind, title, body, data)
  values (
    v_worker, 'super_like', '收到超级点赞',
    '你的碳基输出被超级点赞了，算力余额 +1。',
    jsonb_build_object('answerId', p_answer)
  );
  return query select v_super, v_credits;
end;
$$;

create or replace function public.create_project(
  p_owner uuid,
  p_worker uuid,
  p_question uuid,
  p_answer uuid,
  p_title text default null
)
returns table(project_id uuid, thread_id uuid, new_credits integer)
language plpgsql security definer set search_path = public as $$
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

  select id into v_project from projects
  where owner_device_id = p_owner and worker_device_id = p_worker and status = 'active';
  if v_project is null then
    if v_credits < 10 then raise exception 'INSUFFICIENT_CREDITS'; end if;
    update devices set credits = credits - 10 where id = p_owner returning credits into v_credits;
    insert into projects(owner_device_id, worker_device_id, title, seed_question_id, seed_answer_id)
    values (p_owner, p_worker, coalesce(nullif(p_title, ''), left(v_q.text, 24)), p_question, p_answer)
    returning id into v_project;
    insert into token_ledger(device_id, delta, reason, ref_id)
    values (p_owner, -10, 'create_project', v_project);
  end if;

  select id into v_thread from project_threads
  where project_id = v_project and archived = false
  order by created_at asc limit 1;
  if v_thread is null then
    insert into project_threads(project_id, title, created_by)
    values (v_project, '最初的对话', p_owner) returning id into v_thread;
  end if;

  if not exists (
    select 1 from project_messages
    where project_id = v_project and is_seed = true
      and text = v_q.text
      and answer_text is not distinct from v_a.text
  ) then
    insert into project_messages(
      project_id, thread_id, sender_device_id, role, text, mode, status,
      answer_text, answer_image_url, answer_audio_url, answer_speech_text,
      answer_voice_effect, answer_secs, is_seed, answered_at
    ) values (
      v_project, v_thread, p_owner, 'owner', v_q.text, v_q.mode, 'answered',
      v_a.text, v_a.image_url, v_a.audio_url, v_a.speech_text,
      v_a.voice_effect, v_a.duration_secs, true, v_a.created_at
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

create or replace function public.answer_project_message(
  p_worker uuid,
  p_message uuid,
  p_text text default '',
  p_image text default null,
  p_audio text default null,
  p_speech text default null,
  p_voice_effect integer default 0,
  p_secs integer default null
)
returns table(gained integer, new_credits integer)
language plpgsql security definer set search_path = public as $$
declare
  v_msg public.project_messages;
  v_project public.projects;
  v_credits integer;
  v_gain integer := 1;
begin
  select * into v_msg from project_messages where id = p_message for update;
  if v_msg.id is null or v_msg.status <> 'pending' then raise exception 'MESSAGE_UNAVAILABLE'; end if;
  select * into v_project from projects where id = v_msg.project_id;
  if v_project.worker_device_id <> p_worker or v_project.status <> 'active' then raise exception 'NOT_ALLOWED'; end if;

  update project_messages
  set status = 'answered', answer_text = left(coalesce(p_text,''), 2000),
      answer_image_url = p_image, answer_audio_url = p_audio, answer_speech_text = p_speech,
      answer_voice_effect = greatest(0, least(7, coalesce(p_voice_effect,0))),
      answer_secs = p_secs, answered_at = now()
  where id = p_message;
  update projects set updated_at = now(), unread_owner = unread_owner + 1 where id = v_project.id;
  update devices
  set credits = credits + v_gain, stats_answered = stats_answered + 1,
      stats_perf = least(99, greatest(62, 62 + (stats_answered + 1) * 3 + stats_likes * 2))
  where id = p_worker returning credits into v_credits;
  insert into token_ledger(device_id, delta, reason, ref_id)
  values (p_worker, v_gain, 'project_answer', p_message);
  insert into notifications(device_id, kind, title, body, data)
  values (
    v_project.owner_device_id, 'project_answer', '长期项目有新回复',
    '你的碳基模型回复了项目消息。',
    jsonb_build_object('projectId', v_project.id, 'messageId', p_message)
  );
  return query select v_gain, v_credits;
end;
$$;

create or replace function public.end_call(
  p_device uuid,
  p_question uuid,
  p_duration integer
)
returns table(gained integer, new_credits integer)
language plpgsql security definer set search_path = public as $$
declare
  v_q public.questions;
  v_gain integer;
  v_credits integer;
begin
  select * into v_q from questions where id = p_question for update;
  if v_q.id is null then raise exception 'QUESTION_NOT_FOUND'; end if;
  if v_q.device_id <> p_device and v_q.assigned_device_id <> p_device then raise exception 'NOT_ALLOWED'; end if;
  update call_sessions
  set status = 'ended', ended_at = coalesce(ended_at, now()),
      duration_secs = greatest(duration_secs, greatest(0, coalesce(p_duration, 0)))
  where question_id = p_question;
  v_gain := case when coalesce(p_duration,0) >= 120 then 1 + floor(p_duration / 120.0)::int else 0 end;
  if v_q.assigned_device_id is not null then
    update devices
    set credits = credits + v_gain, stats_answered = stats_answered + case when v_gain > 0 then 1 else 0 end
    where id = v_q.assigned_device_id returning credits into v_credits;
    if v_gain > 0 then
      insert into token_ledger(device_id, delta, reason, ref_id)
      values (v_q.assigned_device_id, v_gain, 'call_duration', p_question);
    end if;
  end if;
  if v_q.status <> 'answered' and coalesce(p_duration,0) > 0 then
    update questions set status = 'answered', answered_at = now() where id = p_question;
  elsif v_q.status <> 'answered' then
    update questions set status = 'expired' where id = p_question;
  end if;
  update worker_sessions set current_question_id = null where device_id = v_q.assigned_device_id;
  return query select v_gain, coalesce(v_credits, 0);
end;
$$;

-- Server-side only tables: RLS is enabled and no anon policies are created.
alter table public.devices enable row level security;
alter table public.worker_sessions enable row level security;
alter table public.rooms enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;
alter table public.ratings enable row level security;
alter table public.worker_blocks enable row level security;
alter table public.mute_words enable row level security;
alter table public.notifications enable row level security;
alter table public.projects enable row level security;
alter table public.project_threads enable row level security;
alter table public.project_messages enable row level security;
alter table public.call_sessions enable row level security;
alter table public.shares enable row level security;
alter table public.reports enable row level security;
alter table public.appeals enable row level security;
alter table public.token_ledger enable row level security;
alter table public.ad_events enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media', 'media', true, 8388608,
  array['image/png','image/jpeg','image/webp','image/gif','image/svg+xml','audio/webm','audio/mp4','audio/mpeg','audio/wav','audio/ogg']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

grant usage on schema public to anon, authenticated;
grant execute on function public.mode_cost(text) to anon, authenticated;
grant execute on function public.mode_seconds(text, integer) to anon, authenticated;
