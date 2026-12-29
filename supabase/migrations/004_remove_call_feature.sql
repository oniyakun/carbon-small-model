update public.questions
set mode = 'normal'
where mode = 'call';

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.questions'::regclass
      and contype = 'c'
      and conname like '%mode%'
  loop
    execute format(
      'alter table public.questions drop constraint if exists %I',
      constraint_row.conname
    );
  end loop;
end;
$$;

alter table public.questions
  add constraint questions_mode_valid
  check (mode in ('normal', 'photo', 'draw', 'voice'));

drop function if exists public.start_call(uuid, uuid);
drop function if exists public.accept_call(uuid, uuid);
drop function if exists public.mark_call_connected(uuid, uuid);
drop function if exists public.end_call(uuid, uuid, integer);
drop table if exists public.call_sessions;

create or replace function public.mode_cost(p_mode text)
returns integer language sql immutable as $$
  select case p_mode
    when 'normal' then 1
    when 'photo' then 2
    when 'draw' then 3
    when 'voice' then 2
    else 1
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
  if p_mode not in ('normal', 'photo', 'draw', 'voice') then
    raise exception 'INVALID_MODE';
  end if;
  if p_mode in ('photo', 'voice') and not (select adult from devices where id = p_device) then
    raise exception 'ADULT_REQUIRED';
  end if;
  if v_credits < v_cost then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  if p_mode in ('photo', 'draw', 'voice') and (select restricted from devices where id = p_device) then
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
        when daily_date = current_date and p_mode in ('photo', 'draw', 'voice') then daily_multimodal_used + 1
        when daily_date <> current_date and p_mode in ('photo', 'draw', 'voice') then 1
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

grant execute on function public.mode_cost(text) to anon, authenticated;
grant execute on function public.create_question(
  uuid, uuid, text, text, integer, uuid[], boolean, text, boolean
) to anon, authenticated;
