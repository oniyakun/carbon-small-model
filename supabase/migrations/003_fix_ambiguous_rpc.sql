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
    select count(*) into v_count from questions q where q.room_id = v_room;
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
  select a.worker_device_id into v_worker from answers a where a.id = p_answer;
  if v_worker is null then raise exception 'ANSWER_NOT_FOUND'; end if;
  select d.credits into v_credits from devices d where d.id = p_device for update;
  if v_credits < 1 then raise exception 'INSUFFICIENT_CREDITS'; end if;
  select coalesce(r.super_count, 0) into v_super
  from ratings r where r.answer_id = p_answer and r.device_id = p_device;
  if v_super >= 99 then raise exception 'MAX_SUPER'; end if;

  update devices d set credits = d.credits - 1
  where d.id = p_device returning d.credits into v_credits;
  insert into ratings(answer_id, device_id, value, super_count)
  values (p_answer, p_device, 'up', 1)
  on conflict (answer_id, device_id)
  do update set value = 'up', super_count = ratings.super_count + 1, updated_at = now()
  returning super_count into v_super;

  update answers a set super_count = a.super_count + 1 where a.id = p_answer;
  update devices d
  set credits = d.credits + 1, stats_likes = d.stats_likes + 1
  where d.id = v_worker;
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
